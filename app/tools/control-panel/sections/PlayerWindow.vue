<script setup lang="ts">
import { ArrowDownToLine, Backpack, Ban, Droplet, ExternalLink, HeartPulse, KeyRound, LogOut, MousePointerClick, Move, Trash2, Utensils, X } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { lazy } from '../../../lib/lazy'
import '../../layout-designer/fonts/fonts.css'
import { CONTENT_KINDS, entityDetails, searchContent, type Content, type Entity, type Item, type Player } from '../../server/calls'
import { ask } from '../ask'
import { duration, number, quote } from '../format'
import { descriptionOfItem, itemList, loadItems, nameOfItem } from '../items'
import { usePanel, usePoll } from '../panel'
import { change } from '../toasts'
import ContentPicture from '../ui/ContentPicture.vue'
import ItemPicture from '../ui/ItemPicture.vue'
import { useContentFiles } from '../use-content'
import { BACKPACK_SLOT, describeItem, useInventory } from '../use-inventory'
import ItemSlots from './ItemSlots.vue'

/** A player the way they see themselves in the game's inventory, with what an admin needs beside it. */
const PlayerFigure = lazy(() => import('../player3d/PlayerFigure.vue'))

const props = defineProps<{ player: Player; everyone: Player[] }>()
const emit = defineEmits<{ close: [] }>()
const { session, can, open, pick } = usePanel()

const dialog = useTemplateRef('dialog')
let opener: Element | null = null
onMounted(() => {
  opener = document.activeElement
  dialog.value?.showModal()
})
onUnmounted(
  () =>
    void nextTick(() => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    })
)

const inventory = useInventory(props.player.steamId)
const { data, problem, picked, pickedItem, isPlacing, isAllowed, put } = inventory
/** Without the right to see it, or when it fails, the figure is still worth showing. */
const clothing = computed(() => data.value?.wear.map((x) => x.shortName) ?? (isAllowed && !problem.value ? null : []))

// ---------- The backpack ----------

const backpack = computed(() => (inventory.itemAt({ container: 'wear', position: BACKPACK_SLOT }) ? data.value?.backpack : null))
const isBackpackOpen = ref(false)
const isBackpack = (slot: typeof picked.value) => slot?.container === 'wear' && slot.position === BACKPACK_SLOT
/** Selecting the backpack opens it and it stays open for the things in it, until it is let go of. */
watch(picked, (now, before) => {
  if (isBackpack(now)) isBackpackOpen.value = true
  else if (!now && isBackpack(before)) isBackpackOpen.value = false
})
watch(backpack, (now) => {
  if (now === null) isBackpackOpen.value = false
})

/** Esc takes back the last thing first: moving, then what is selected, the backpack and the window. */
function back() {
  if (isPlacing.value) isPlacing.value = false
  else if (picked.value) inventory.pick(null)
  else if (isBackpackOpen.value) isBackpackOpen.value = false
  else emit('close')
}

const isOnline = computed(() => props.player.ping >= 0)
const name = computed(() => props.player.name || props.player.steamId)
const address = computed(() => (props.player.address === 'hidden' ? '' : props.player.address.replace(/:\d+$/, '')))
const hasBorrowed = computed(() => props.player.ownerSteamId !== '0' && props.player.ownerSteamId !== props.player.steamId)
const team = computed(() => props.player.team?.members.map((steamId) => ({ steamId, player: props.everyone.find((x) => x.steamId === steamId) })) ?? [])

// ---------- Health, water and food ----------

const entity = shallowRef<Entity | null>(null)
usePoll(async () => {
  if (can('entities_view')) entity.value = await entityDetails(session.link, props.player.entityId)
}, 2500)

const vitals = computed(() => {
  const { combat, player } = entity.value ?? {}
  return [
    { label: 'Health', kind: 'health', icon: HeartPulse, value: combat?.health ?? props.player.health, max: combat?.maxHealth || 100 },
    ...(player
      ? [
          { label: 'Water', kind: 'water', icon: Droplet, value: player.thirst, max: player.maxThirst },
          { label: 'Food', kind: 'food', icon: Utensils, value: player.hunger, max: player.maxHunger },
        ]
      : []),
  ]
})

// ---------- The selected item ----------

const urlOf = useContentFiles()
const titleOf = (item: Item) => item.details?.name || (item.details?.blueprint ? `${nameOfItem(item.details.blueprint)} blueprint` : nameOfItem(item.shortName))

function detailsOf(item: Item) {
  const { details } = item
  const rows: [label: string, value: string][] = []
  if (!details) return rows
  if (details.name) rows.push(['Item', nameOfItem(item.shortName)])
  if (details.text) rows.push(['Written on it', details.text])
  if (details.ammo) rows.push(['Loaded', `${details.ammo.loaded} of ${details.ammo.capacity}${details.ammo.shortName ? `, ${nameOfItem(details.ammo.shortName)}` : ''}`])
  if (details.contents.length) rows.push(['In it', details.contents.map((x) => `${nameOfItem(x.shortName)}${x.amount > 1 ? ` x${number(x.amount)}` : ''}`).join(', ')])
  if (details.ownership.length) rows.push(['From', details.ownership.map((x) => `${x.name}${x.reason ? ` (${x.reason})` : ''}`).join(', ')])
  return rows
}

/** The picture on a photo. The item only knows which one it is, so its file comes from the server. */
const photo = shallowRef<Content | null>(null)
watch(
  () => (can('content_view') ? inventory.pickedItem.value?.details?.content : undefined),
  async (netId) => {
    photo.value = null
    if (!netId || netId === '0') return
    const found = await searchContent(session.link, CONTENT_KINDS, netId, 0, 10).catch(() => null)
    if (inventory.pickedItem.value?.details?.content === netId) photo.value = found?.items.find((x) => x.netId === netId) ?? null
  }
)

// ---------- Kicking and banning ----------

const isGone = async () => !(await session.refreshPlayers()).online.some((x) => x.steamId === props.player.steamId)

async function kick() {
  const reason = await ask({ title: `Kick ${name.value}?`, text: 'They’re disconnected and can join again right away. Everyone sees it in the chat.', confirm: 'Kick', isDangerous: true, input: { label: 'Reason, shown to the player', value: '' } })
  if (reason === null) return
  const target = name.value
  await change({ write: () => session.run(`kick ${props.player.steamId} ${quote(reason || 'No reason given')}`), check: isGone, done: `${target} was kicked`, failed: `${target} is still online. The console shows what the server said.` })
}

async function ban() {
  const reason = await ask({ title: `Ban ${name.value}?`, text: 'They can’t join this server again until you run unban with their Steam ID.', confirm: 'Ban', isDangerous: true, input: { label: 'Reason, shown to the player', value: '' } })
  if (reason === null) return
  const { steamId } = props.player
  const target = name.value
  let isBanned = false
  const stop = session.link.on('ConsoleLog', (r) => {
    const line = r.string()
    if (line.includes(steamId) && /banned/i.test(line)) isBanned = true
  })
  await change({ write: () => session.run(`banid ${steamId} ${quote(target)} ${quote(reason || 'No reason given')}`), check: async () => isBanned && (await isGone()), done: `${target} is banned`, failed: `The server didn’t confirm the ban of ${target}. Look in the console.` })
  stop()
}

// ---------- Giving ----------

const newItem = ref('')
const newAmount = ref(1)
async function give() {
  if (await inventory.give(newItem.value, newAmount.value)) newItem.value = ''
}
</script>

<template>
  <dialog ref="dialog" class="player-window" :aria-label="name" @cancel.prevent="back" @keydown.esc.prevent.stop="back" @mousedown.self="emit('close')">
    <div class="window" @mousedown.self="emit('close')">
      <header>
        <div class="who">
          <h2 :title="name">{{ name }}</h2>
          <p class="status numbers">
            <i :class="{ online: isOnline }" />
            {{ isOnline ? `Online for ${duration(player.connectedSeconds)}, ${player.ping} ms` : 'Sleeping' }}
          </p>
        </div>
        <button type="button" class="close" @click="emit('close')">Close <X :size="17" /></button>
      </header>

      <section class="look" :class="{ open: isBackpackOpen }" aria-label="Clothing">
        <PlayerFigure class="body" :steam-id="player.steamId" :name="name" :clothing="clothing" :is-turned="isBackpackOpen" />
        <template v-if="isAllowed && !problem">
          <div v-if="isBackpackOpen" class="contents">
            <h3 class="label">Backpack</h3>
            <ItemSlots v-if="backpack" :inventory="inventory" container="backpack" label="Backpack slot" :count="backpack.capacity" :columns="4" />
            <p v-else class="note">This server’s Carbon doesn’t send what’s in a backpack yet.</p>
          </div>
          <ItemSlots class="backpack" :inventory="inventory" container="wear" label="Backpack" :first="BACKPACK_SLOT" :count="1" :columns="1" :icon="Backpack" :badge="backpack ? `${backpack.items.length}/${backpack.capacity}` : undefined" />
          <ItemSlots :inventory="inventory" container="wear" label="Clothing" :count="7" :columns="7" />
        </template>
        <p v-else-if="!isAllowed" class="note">Your account needs players_inventory to see what they wear and carry.</p>
      </section>

      <section v-if="isAllowed" class="carried" aria-label="Inventory">
        <p v-if="problem" class="note">{{ problem }}</p>
        <template v-else>
          <div class="card">
            <template v-if="pickedItem">
              <div class="title">
                <h3 class="ellipsis">{{ titleOf(pickedItem) }}</h3>
                <span class="picture"><ItemPicture :short-name="pickedItem.shortName" /></span>
              </div>
              <div class="more">
                <button v-if="photo" type="button" class="photo" title="Open it in User Generated Content" @click="open('ugc', photo.netId)"><ContentPicture :content="photo" :url-of="urlOf" /></button>
                <p v-else-if="descriptionOfItem(pickedItem.shortName)" class="description">{{ descriptionOfItem(pickedItem.shortName) }}</p>
                <dl class="facts numbers">
                  <template v-for="[label, value] in detailsOf(pickedItem)" :key="label">
                    <dt>{{ label }}</dt>
                    <dd>{{ value }}</dd>
                  </template>
                  <dt>Amount</dt>
                  <dd>{{ number(pickedItem.amount) }}</dd>
                  <template v-if="pickedItem.hasCondition">
                    <dt>Condition</dt>
                    <dd>{{ Math.round(pickedItem.condition) }} of {{ Math.round(pickedItem.maxCondition) }}</dd>
                  </template>
                  <template v-if="pickedItem.details && pickedItem.details.skin !== '0'">
                    <dt>Skin</dt>
                    <dd>
                      <a v-if="pickedItem.details.skin.length > 6" class="link" :href="`https://steamcommunity.com/sharedfiles/filedetails/?id=${pickedItem.details.skin}`" target="_blank" rel="noopener">{{ pickedItem.details.skin }}</a>
                      <template v-else>{{ pickedItem.details.skin }}</template>
                    </dd>
                  </template>
                  <dt>Short name</dt>
                  <dd>{{ pickedItem.shortName }}</dd>
                </dl>
              </div>
              <div class="ends">
                <button type="button" :aria-pressed="isPlacing" @click="isPlacing = !isPlacing"><Move :size="16" /> Move</button>
                <button type="button" @click="put({ container: 'drop', position: 0 })" @dragover.prevent @drop.prevent="inventory.drop({ container: 'drop', position: 0 })"><ArrowDownToLine :size="16" /> Drop</button>
                <button type="button" class="delete" @click="put({ container: 'delete', position: 0 })" @dragover.prevent @drop.prevent="inventory.drop({ container: 'delete', position: 0 })"><Trash2 :size="16" /> Delete</button>
              </div>
            </template>
            <p class="hint" :class="{ alone: !pickedItem }" role="status">
              <MousePointerClick v-if="!pickedItem" :size="26" :stroke-width="1.3" aria-hidden="true" />
              <span v-if="pickedItem" class="sr-only">{{ describeItem(pickedItem) }}.</span>
              {{ isPlacing ? 'Select the slot it goes to.' : pickedItem ? 'Drag it to another slot, or use Move.' : data ? 'Select an item to see more about it. Drag it to move it.' : 'Loading the inventory' }}
            </p>
          </div>
          <h3 class="label">Inventory</h3>
          <ItemSlots :inventory="inventory" container="main" label="Inventory" :count="24" :columns="6" />
          <ItemSlots class="belt" :inventory="inventory" container="belt" label="Belt" :count="6" :columns="6" />
        </template>
      </section>

      <section class="about" aria-label="About the player">
        <div class="details">
          <dl class="block facts numbers">
            <dt>Steam ID</dt>
            <dd class="with-copy">{{ player.steamId }} <CopyButton :text="player.steamId" label="Copy the Steam ID" /></dd>
            <template v-if="address">
              <dt>IP address</dt>
              <dd class="with-copy">{{ address }} <CopyButton :text="address" label="Copy the IP address" /></dd>
            </template>
            <template v-if="hasBorrowed">
              <dt>Game owned by</dt>
              <dd><a class="link" :href="`https://steamcommunity.com/profiles/${player.ownerSteamId}`" target="_blank" rel="noopener">{{ player.ownerSteamId }}</a> (family sharing)</dd>
            </template>
            <template v-if="player.violationLevel > 0">
              <dt>Violations</dt>
              <dd>{{ player.violationLevel.toFixed(1) }}</dd>
            </template>
          </dl>

          <div class="actions">
            <a :href="`https://steamcommunity.com/profiles/${player.steamId}`" target="_blank" rel="noopener"><ExternalLink :size="16" /> Steam profile</a>
            <button v-if="can('permissions_view')" type="button" @click="open('permissions', `user:${player.steamId}`)"><KeyRound :size="16" /> Permissions</button>
            <button v-if="can('entities_view')" type="button" @click="open('entities', player.entityId)"><HeartPulse :size="16" /> Health, food and position</button>
            <template v-if="can('console_input')">
              <button v-if="isOnline" type="button" class="danger" @click="kick"><LogOut :size="16" /> Kick</button>
              <button type="button" class="danger" @click="ban"><Ban :size="16" /> Ban</button>
            </template>
          </div>

          <div v-if="team.length" class="block">
            <h3 class="label">Team</h3>
            <ul>
              <li v-for="member in team" :key="member.steamId">
                <span v-if="member.steamId === player.steamId">{{ name }}</span>
                <button v-else-if="member.player" type="button" class="link" @click="pick(member.steamId)">{{ member.player.name }}</button>
                <span v-else class="numbers muted">{{ member.steamId }}</span>
                <span v-if="member.steamId === player.team!.leader" class="tag">Leader</span>
                <span v-if="member.player && member.player.ping < 0" class="tag">Sleeping</span>
              </li>
            </ul>
          </div>

          <div v-if="data?.looting" class="block">
            <h3 class="label">In the container they have open</h3>
            <ul>
              <li v-for="item in data.looting.items" :key="item.position">{{ describeItem(item) }}</li>
              <li v-if="data.looting.items.length === 0" class="muted">Empty</li>
            </ul>
          </div>

          <form v-if="data && can('console_input')" class="block give" @submit.prevent="give">
            <label class="labeled">Give an item<input v-model="newItem" class="field" list="item-names" placeholder="rifle.ak" autocomplete="off" spellcheck="false" @focus="loadItems" /></label>
            <label class="labeled">Amount<input v-model.number="newAmount" class="field" type="number" min="1" max="100000" required /></label>
            <button type="submit" class="button small" :disabled="!newItem.trim()">Give</button>
            <datalist id="item-names">
              <option v-for="item in itemList" :key="item.shortName" :value="item.shortName">{{ item.name }}</option>
            </datalist>
          </form>
        </div>

        <dl class="vitals numbers">
          <div v-for="vital in vitals" :key="vital.kind" :class="vital.kind">
            <dt><component :is="vital.icon" :size="17" aria-hidden="true" /><span class="sr-only">{{ vital.label }}</span></dt>
            <dd :title="`${vital.label} ${vital.value.toFixed(0)} of ${vital.max.toFixed(0)}`"><i :style="{ width: `${Math.min(100, (vital.value / vital.max) * 100)}%` }" /><span>{{ vital.value.toFixed(0) }}</span></dd>
          </div>
        </dl>
      </section>
    </div>
  </dialog>
</template>

<style>
/* The page behind stays where it is. */
html:has(.player-window[open]) {
  overflow: hidden;
}
</style>

<style scoped>
dialog {
  /* What Rust's own interface is written in. */
  --font: 'Roboto Condensed', 'Archivo Variable', system-ui, sans-serif;
  --gap: 4px;
  --slot: clamp(46px, min(5.1vw, 8.4dvh), 88px);
  --panel: rgb(236 232 226 / 0.055);
  --pressed: rgb(236 232 226 / 0.16);

  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  padding: 0;
  overflow-y: auto;
  border: 0;
  background: none;
  color: var(--text);
  font-family: var(--font);
}

dialog::backdrop {
  background: radial-gradient(80% 90% at 30% 45%, rgb(52 48 43 / 0.86), rgb(17 16 15 / 0.95));
  backdrop-filter: blur(20px) saturate(0.5);
}

dialog:focus-visible {
  outline: none;
}

.window {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: auto auto minmax(264px, 330px);
  gap: 18px clamp(18px, 2.4vw, 40px);
  align-content: center;
  justify-content: center;
  height: 100%;
  min-height: 580px;
  max-height: 1000px;
  margin: auto;
  padding: 22px clamp(16px, 2.5vw, 48px) 26px;
}

/* Taller screens keep it together in the middle. */
@media (min-height: 1000px) {
  .window {
    margin-top: calc((100dvh - 1000px) / 2);
  }
}

header {
  display: flex;
  grid-column: 1 / -1;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.who {
  min-width: 0;
}

h2 {
  overflow: hidden;
  font-size: 28px;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  color: var(--muted);
  font-size: 14.5px;
}

.status i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--faint);
}

.status .online {
  background: var(--good);
}

.close,
.actions > *,
.ends button {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 0 14px;
  background: rgb(236 232 226 / 0.08);
  font-size: 14.5px;
  font-weight: 540;
  text-align: left;
  transition: background 0.12s;
}

.close {
  flex: none;
}

.close:hover,
.actions > :hover,
.ends button:hover {
  background: var(--pressed);
}

.ends [aria-pressed='true'] {
  background: #1f6596;
}

.more {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.photo {
  display: block;
  width: 100%;
  margin-bottom: 10px;
}

.photo > * {
  height: 120px;
}

.actions svg,
.ends svg {
  flex: none;
  color: var(--muted);
}

.danger,
.danger svg,
.delete,
.delete svg {
  color: var(--bad);
}

.label {
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 600;
}

.note {
  max-width: 320px;
  color: var(--muted);
  font-size: 14px;
}

/* ---------- The player ---------- */

.look {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: calc(7 * var(--slot) + 6 * var(--gap));
  min-height: 0;
}

.body {
  flex: 1;
  width: 100%;
  background: radial-gradient(48% 46% at 50% 50%, rgb(236 226 208 / 0.13), transparent);
}

/* Left of the figure, which makes room and turns its back. */
.contents {
  --slot: var(--small);

  position: absolute;
  top: 0;
  bottom: calc(2 * var(--full) + 24px);
  left: 0;
  width: calc(4 * var(--small) + 3 * var(--gap));
  overflow-y: auto;
}

.contents .label {
  margin-bottom: 8px;
}

.contents :deep(.amount) {
  font-size: 11px;
}

.look {
  --full: var(--slot);
  --small: calc(var(--slot) * 0.74);
}

.open .body {
  align-self: flex-end;
  width: calc(100% - 4 * var(--small) - 3 * var(--gap));
}

/* Beside the feet, so the figure gets the whole height. */
.backpack {
  position: absolute;
  bottom: calc(var(--slot) + 10px + var(--gap));
  left: 0;
}

/* ---------- What they carry ---------- */

.carried {
  display: flex;
  flex-direction: column;
  width: calc(6 * var(--slot) + 5 * var(--gap));
  min-height: 0;
}

/* Always there, so the slots stay in place when something is picked. */
.card {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  background: var(--panel);
}

.title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 14px;
  background: rgb(236 232 226 / 0.08);
}

.title h3 {
  font-size: 19px;
}

.picture {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: 58px;
  height: 58px;
}

.description {
  padding: 10px 14px 0;
  font-size: 14px;
  line-height: 1.45;
}

.card .facts {
  gap: 2px 20px;
  padding: 10px 14px;
  font-size: 14px;
}

.ends {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: var(--gap);
  margin-top: auto;
  padding: 0 14px;
}

.ends button {
  min-height: 34px;
}

.hint {
  padding: 8px 14px 10px;
  color: var(--muted);
  font-size: 13.5px;
}

.hint.alone {
  display: grid;
  justify-items: center;
  gap: 10px;
  max-width: 260px;
  margin: auto;
  color: var(--faint);
  font-size: 14px;
  text-align: center;
  text-wrap: balance;
}

.carried .label {
  margin: 14px 0 8px;
}

.belt {
  margin-top: 10px;
}

/* ---------- About them ---------- */

.about {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  min-height: 0;
}

.details {
  display: grid;
  flex: 1;
  align-content: start;
  gap: 14px;
  min-height: 0;
  overflow-y: auto;
}

.block {
  padding: 12px 14px;
  background: var(--panel);
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

.actions {
  display: grid;
  gap: var(--gap);
}

ul {
  display: grid;
  gap: 4px;
  margin-top: 6px;
  padding: 0;
  list-style: none;
  font-size: 14.5px;
}

li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.give {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 72px auto;
  align-items: end;
  gap: 8px;
}

.give .button {
  min-height: 34px;
}

.vitals {
  display: grid;
  flex: none;
  gap: var(--gap);
}

.vitals > div {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  height: 34px;
  background: rgb(236 232 226 / 0.075);
}

.vitals dt {
  display: grid;
  place-items: center;
  color: var(--muted);
}

.vitals dd {
  position: relative;
  margin: 4px 4px 4px 0;
}

.vitals i {
  position: absolute;
  inset: 0 auto 0 0;
  transition: width 0.3s;
}

.vitals dd span {
  position: relative;
  padding-left: 10px;
  color: #fff;
  font-size: 15px;
  font-weight: 560;
  line-height: 26px;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.6);
}

.health i {
  background: #6d8f2c;
}

.water i {
  background: #2f7cac;
}

.food i {
  background: #b0602e;
}

@media (max-width: 1080px) {
  dialog {
    --slot: clamp(44px, min(6.1vw, 8.4dvh), 80px);
  }

  .window {
    grid-template-columns: auto auto;
    grid-template-rows: auto minmax(520px, calc(100dvh - 130px)) auto;
    align-content: start;
    height: auto;
    max-height: none;
    margin-top: 0;
  }

  .about {
    grid-column: 1 / -1;
  }

  /* It scrolls to the rest, and the way out stays in sight. */
  .close {
    position: sticky;
    top: 16px;
    z-index: 2;
    background: var(--raised);
  }
}

@media (max-width: 760px) {
  dialog {
    --slot: calc((100vw - 28px - 6 * var(--gap)) / 7);
  }

  .window {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
    padding: 14px 14px 32px;
  }

  .look,
  .carried {
    width: 100%;
  }

  /* What an admin came for goes first. */
  header {
    order: -2;
  }

  .about {
    order: -1;
  }

  .actions {
    grid-template-columns: 1fr 1fr;
  }

  .actions > * {
    min-height: 44px;
    line-height: 1.25;
  }

  .body {
    flex: none;
    height: 58dvh;
  }

  /* Too narrow for both: the backpack goes under the clothes. */
  .open .body {
    width: 100%;
  }

  .contents {
    position: static;
    order: 1;
    width: 100%;
  }

  /* From the top, as what is in it can come below. */
  .backpack {
    top: calc(58dvh - var(--slot));
    bottom: auto;
  }

  .carried {
    --slot: calc((100vw - 28px - 5 * var(--gap)) / 6);
  }

  /* Under the slots, near where the thumb is. */
  .card {
    flex: none;
    order: 1;
    min-height: 120px;
    margin-top: 14px;
  }
}

/* Phones have no game to take the figure from. */
@media (max-width: 760px) and (pointer: coarse) {
  .body.without-files {
    display: none;
  }

  .without-files ~ .backpack {
    position: static;
    align-self: flex-start;
  }
}
</style>
