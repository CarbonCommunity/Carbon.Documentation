<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, toRaw } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { entityContainers, entityDetails, killEntity, saveEntity, type Entity, type ItemContainer, type PlayerVitals } from '../../server/calls'
import { ask } from '../ask'
import { usePanel } from '../panel'
import { change, messageOf } from '../toasts'
import ItemPicture from '../ui/ItemPicture.vue'
import SidePanel from '../ui/SidePanel.vue'
import { describeItem } from '../use-inventory'
import { number } from '../format'
import { loadItems } from '../items'

const props = defineProps<{ netId: string }>()
const emit = defineEmits<{ close: []; killed: [] }>()
const { session, can, pick, open } = usePanel()

const AXES = ['X', 'Y', 'Z'] as const
type Vital = Exclude<keyof PlayerVitals, 'displayName' | 'userId'>
const VITALS: [label: string, value: Vital, max: Vital][] = [
  ['Water', 'thirst', 'maxThirst'],
  ['Food', 'hunger', 'maxHunger'],
  ['Radiation', 'rads', 'maxRads'],
  ['Bleeding', 'bleed', 'maxBleed'],
]

const entity = shallowRef<Entity | null>(null)
/** What the fields hold. Only sent with Save. */
const draft = ref<Entity | null>(null)
const problem = ref('')
const isBusy = ref(false)
const canEdit = computed(() => can('entities_edit'))
const title = computed(() => entity.value?.player?.displayName || entity.value?.shortName || `Entity ${props.netId}`)

/** Only the fields that are saved. */
const essence = (x: Entity) => JSON.stringify([x.owner, x.skin, x.position, x.rotation, x.combat, x.player])
const isChanged = computed(() => !!entity.value && !!draft.value && essence(entity.value) !== essence(draft.value))

/** Two decimals are plenty to read and edit. The server sends 51.209999084472656. */
const tidy = (x: Entity) => JSON.parse(JSON.stringify(x, (_, value) => (typeof value === 'number' ? Math.round(value * 100) / 100 : value))) as Entity

async function refresh() {
  problem.value = ''
  try {
    const next = tidy(await entityDetails(session.link, props.netId))
    // The answer to an earlier question can come in late.
    if (next.netId !== props.netId) return
    entity.value = next
    draft.value = structuredClone(next)
    void lookInside()
  } catch (error) {
    problem.value = messageOf(error)
  }
}
onMounted(refresh)

/** What is in a box, a corpse or a dropped bag. */
const containers = shallowRef<ItemContainer[]>([])
async function lookInside() {
  if (!can('players_inventory') || entity.value?.player) return
  // Older servers don't answer this.
  containers.value = await entityContainers(session.link, props.netId).catch(() => [])
  if (containers.value.length) loadItems()
}

const undo = () => (draft.value = structuredClone(entity.value))

type Numbers = number[] | Record<string, number>
const entriesOf = (x: Numbers) => Object.entries(x) as [string, number][]
const valueOf = (x: Numbers, key: string) => (x as Record<string, number>)[key]

/** The groups of numbers that can be edited. */
const PARTS: ((x: Entity) => Numbers | null | undefined)[] = [(x) => x.position, (x) => x.rotation, (x) => x.combat as Numbers | null, (x) => vitalsOf(x)]
const vitalsOf = (x: Entity) => x.player && Object.fromEntries(VITALS.flatMap(([, value, max]) => [value, max]).map((key) => [key, x.player![key]]))

/** What the server has right now, with only the edited fields replaced. Things move and get hurt while the panel is open. */
function merge(now: Entity, shown: Entity, wanted: Entity) {
  const next = structuredClone(now)
  if (wanted.owner !== shown.owner) next.owner = wanted.owner
  if (wanted.skin !== shown.skin) next.skin = wanted.skin
  const targets = [next.position, next.rotation, next.combat, next.player] as (Numbers | null)[]
  PARTS.forEach((part, i) => {
    const [old, edited, target] = [part(shown), part(wanted), targets[i]]
    if (!old || !edited || !target) return
    for (const [key, value] of entriesOf(edited)) if (value !== valueOf(old, key)) Object.assign(target, { [key]: value })
  })
  return next
}

/** The server clamps to the most there can be. */
function clamp(x: Entity) {
  const next = structuredClone(x)
  if (next.combat) next.combat.health = Math.min(next.combat.health, next.combat.maxHealth)
  if (next.player) for (const [, value, max] of VITALS) next.player[value] = Math.min(next.player[value], next.player[max])
  return next
}

/** Did it take the edits? Things move and tick by themselves, so each number only has to be nearer to the new value than to the old one. */
function isTaken(now: Entity, before: Entity, wanted: Entity) {
  if (now.owner !== wanted.owner || now.skin !== wanted.skin) return false
  return PARTS.every((part, i) => {
    const [is, was, want] = [part(now), part(before), part(wanted)]
    if (!is || !was || !want) return true
    const edits = entriesOf(want).filter(([key, value]) => Math.abs(value - valueOf(was, key)) > 0.01)
    if (part === PARTS[1]) {
      // The same angles can come back written in another way, and players turn by themselves.
      return !edits.length || !!now.player || entriesOf(is).some(([key, value]) => Math.abs(value - valueOf(was, key)) > 0.01)
    }
    return edits.every(([key, value]) => Math.abs(valueOf(is, key) - value) < Math.abs(valueOf(is, key) - valueOf(was, key)))
  })
}

/** `edit` gets the entity as it is on the server at that moment. */
async function save(edit: (now: Entity) => Entity, done: string) {
  problem.value = ''
  isBusy.value = true
  try {
    const before = await entityDetails(session.link, props.netId)
    const wanted = edit(before)
    const saved = await change({
      write: () => saveEntity(session.link, wanted),
      check: async () => isTaken(await entityDetails(session.link, props.netId), before, clamp(wanted)),
      done,
      failed: 'The server didn’t take all of it.',
    })
    if (saved) await refresh()
  } catch (error) {
    problem.value = `Nothing was saved. ${messageOf(error)}`
  }
  isBusy.value = false
}

function saveDraft() {
  const [shown, wanted] = [entity.value!, structuredClone(toRaw(draft.value!))]
  if (!/^\d+$/.test(wanted.owner) || !/^\d+$/.test(wanted.skin)) {
    problem.value = 'Owner and skin are whole numbers. Use 0 for none.'
    return
  }
  return save((now) => merge(now, shown, wanted), 'Saved')
}

const heal = () =>
  save(
    (now) => {
      const wanted = structuredClone(now)
      if (wanted.combat) wanted.combat.health = wanted.combat.maxHealth
      if (wanted.player) Object.assign(wanted.player, { thirst: wanted.player.maxThirst, hunger: wanted.player.maxHunger, rads: 0, bleed: 0 })
      return wanted
    },
    entity.value!.player ? `${title.value} is healed and fed` : `${title.value} is at full health`
  )

async function kill() {
  const isPlayer = !!entity.value?.player
  const answer = await ask({ title: `Kill ${title.value}?`, text: isPlayer ? 'The player dies on the spot and drops what they carry.' : 'It’s removed from the world, with everything in it. This can’t be undone.', confirm: 'Kill', isDangerous: true })
  if (answer === null) return
  isBusy.value = true
  const position = entity.value!.position
  const isDead = await change({
    write: () => killEntity(session.link, props.netId),
    // A player entity can stay and come back somewhere else. For the rest, being asked for and not there is the sign.
    check: async () => {
      try {
        const now = await session.link.call('EntityDetails', (r) => r.uint64().toString() === props.netId, (w) => w.uint64(BigInt(props.netId)), 1500)
        if (!isPlayer || !now) return false
        const next = await entityDetails(session.link, props.netId)
        return (next.combat?.health ?? 0) <= 0 || next.position.some((x, i) => Math.abs(x - position[i]) > 20)
      } catch {
        return session.link.state.value.status === 'online'
      }
    },
    done: `${title.value} was killed`,
    failed: `${title.value} is still there.`,
  })
  isBusy.value = false
  if (!isDead) return
  emit('killed')
  emit('close')
}
</script>

<template>
  <SidePanel :title="title" @close="emit('close')">
    <div v-if="problem && !entity" class="state">
      <p class="muted">It may be gone. The server only answers for things that exist.</p>
      <button type="button" class="button small" @click="refresh">Try again</button>
    </div>
    <p v-else-if="!entity || !draft" class="state muted" role="status">Loading</p>
    <form v-else @submit.prevent="saveDraft">
      <div class="top">
        <img :src="`https://cdn.carbonmod.gg/prefabs/${entity.prefabId}.png`" alt="" @error="($event.target as HTMLImageElement).hidden = true" />
        <dl class="facts numbers">
          <dt>Type</dt>
          <dd>{{ entity.type }}</dd>
          <dt>Net ID</dt>
          <dd class="with-copy">{{ entity.netId }}<CopyButton :text="entity.netId" label="Copy the net ID" /></dd>
          <dt>Prefab</dt>
          <dd class="mono">{{ entity.name }}</dd>
        </dl>
      </div>
      <p v-if="entity.flags.length" class="flags"><span v-for="flag in entity.flags" :key="flag" class="tag">{{ flag }}</span></p>

      <div class="actions">
        <button type="button" class="button small" :disabled="isBusy" @click="refresh">Refresh</button>
        <button v-if="entity.player && can('players_view')" type="button" class="button small" @click="open('players', entity.player.userId)">Player</button>
        <template v-if="canEdit">
          <button v-if="entity.combat" type="button" class="button small" :disabled="isBusy" @click="heal">{{ entity.player ? 'Heal and feed' : 'Repair' }}</button>
          <button type="button" class="button small danger" :disabled="isBusy" @click="kill">Kill</button>
        </template>
      </div>

      <fieldset :disabled="!canEdit || isBusy">
        <div v-if="draft.combat" class="two">
          <label class="labeled">Health<input v-model.number="draft.combat.health" class="field" type="number" step="any" min="0" required /></label>
          <label class="labeled">Most health<input v-model.number="draft.combat.maxHealth" class="field" type="number" step="any" min="0" required /></label>
        </div>
        <template v-if="draft.player">
          <div v-for="[label, value, max] in VITALS" :key="value" class="two">
            <label class="labeled">{{ label }}<input v-model.number="draft.player[value]" class="field" type="number" step="any" min="0" required /></label>
            <label class="labeled">Most {{ label.toLowerCase() }}<input v-model.number="draft.player[max]" class="field" type="number" step="any" min="0" required /></label>
          </div>
        </template>
        <div class="three" role="group" aria-label="Position">
          <label v-for="(axis, i) in AXES" :key="axis" class="labeled">Position {{ axis }}<input v-model.number="draft.position[i]" class="field" type="number" step="any" required /></label>
        </div>
        <div class="three" role="group" aria-label="Rotation">
          <label v-for="(axis, i) in AXES" :key="axis" class="labeled">Rotation {{ axis }}<input v-model.number="draft.rotation[i]" class="field" type="number" step="any" required /></label>
        </div>
        <div class="two">
          <label class="labeled">Owner, Steam ID<input v-model.trim="draft.owner" class="field" inputmode="numeric" pattern="\d+" required /></label>
          <label class="labeled">Skin<input v-model.trim="draft.skin" class="field" inputmode="numeric" pattern="\d+" required /></label>
        </div>
      </fieldset>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <div v-if="canEdit" class="save">
        <button type="submit" class="button small primary" :disabled="!isChanged || isBusy">Save</button>
        <button v-if="isChanged" type="button" class="button small quiet" @click="undo">Undo</button>
        <button v-if="entity.owner !== '0' && can('players_view')" type="button" class="button small quiet" @click="open('players', entity.owner)">Go to owner</button>
      </div>

      <section v-for="(container, i) in containers" :key="i">
        <h3>
          Inside <span class="small-text numbers">{{ container.items.length }} of {{ container.capacity }}</span>
        </h3>
        <ul v-if="container.items.length" class="items">
          <li v-for="item in [...container.items].sort((a, b) => a.position - b.position)" :key="item.position" :title="describeItem(item)">
            <ItemPicture :short-name="item.shortName" /><span class="sr-only">{{ describeItem(item) }}</span
            ><span v-if="item.amount > 1" class="amount numbers" aria-hidden="true">x{{ number(item.amount) }}</span>
          </li>
        </ul>
        <p v-else class="small-text">Nothing</p>
      </section>

      <section v-if="entity.parent || entity.children.length">
        <h3>Attached</h3>
        <ul>
          <li v-if="entity.parent">
            <button type="button" class="link" @click="pick(entity.parent.netId)">{{ entity.parent.shortName }}</button> <span class="small-text">it sits on this</span>
          </li>
          <li v-for="child in entity.children" :key="child.netId">
            <button type="button" class="link" @click="pick(child.netId)">{{ child.shortName }}</button> <span class="small-text numbers">{{ child.netId }}</span>
          </li>
        </ul>
      </section>
    </form>
  </SidePanel>
</template>

<style scoped>
.state {
  display: grid;
  justify-items: start;
  gap: 12px;
  margin-top: 20px;
}

.top {
  display: flex;
  gap: 16px;
  margin-top: 16px;
}

.top img {
  flex: none;
  width: 84px;
  height: 84px;
  object-fit: contain;
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

.flags,
.actions,
.save {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}

fieldset {
  display: grid;
  gap: 12px;
  margin: 20px 0 0;
  padding: 0;
  border: 0;
}

.two,
.three {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.three {
  grid-template-columns: 1fr 1fr 1fr;
}

.problem {
  margin-top: 12px;
  color: var(--bad);
}

section {
  margin-top: 24px;
}

h3 {
  font-size: 15px;
}

ul {
  margin-top: 6px;
  padding: 0;
  list-style: none;
}

.items {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.items li {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  overflow: hidden;
  background: rgb(236 232 226 / 0.075);
}

.amount {
  position: absolute;
  right: 4px;
  bottom: 1px;
  font-size: 12px;
  text-shadow: 0 0 3px #000, 0 1px 2px #000;
}
</style>
