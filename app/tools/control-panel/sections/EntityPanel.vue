<script setup lang="ts">
import { ArrowLeft, Crosshair, Drumstick, Droplet, ExternalLink, Heart, HeartCrack, LayoutGrid, MapPin, Radar, Radiation, UserRound, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, useTemplateRef, watch, type Component } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { entityContainers, entityDetails, inventory, killEntity, saveEntity, type Entity, type ItemContainer, type PlayerVitals } from '../../server/calls'
import { lazy } from '../../../lib/lazy'
import { ask } from '../ask'
import AxisField from '../entities/AxisField.vue'
import HeadingDial from '../entities/HeadingDial.vue'
import { categoryOf, modelPaths, outfitOf, titleOf, worldPosition } from '../entities/kinds'
import OwnerField from '../entities/OwnerField.vue'
import VitalBar from '../entities/VitalBar.vue'
import { gridSquare } from '../map3d/world/places'
import { usePanel, usePoll } from '../panel'
import { change, messageOf } from '../toasts'
import ItemPicture from '../ui/ItemPicture.vue'
import { describeItem } from '../use-inventory'
import { number } from '../format'
import { loadItems } from '../items'

/** Three.js and all that comes with it only load when something is opened. */
const PrefabModel = lazy(() => import('../prefab3d/PrefabModel.vue'))
const PlayerFigure = lazy(() => import('../player3d/PlayerFigure.vue'))

/** Everything about one entity, over the list it was picked in. */
const props = defineProps<{ netId: string; ownerName?: string; canFilter: boolean; hasMap: boolean; /** The next press on the map says where this goes. */ isMoving: boolean }>()
const emit = defineEmits<{
  close: []
  killed: []
  /** Every time the server said where it is. */
  seen: [entity: Entity, position: [number, number, number]]
  show: [position: [number, number, number]]
  similar: [prefabId: number]
  around: [position: [number, number, number]]
  owned: [steamId: string]
  /** Asks for a press on the map, or not anymore. */
  'update:isMoving': [isMoving: boolean]
  /** Where it would go when it's saved. Null when it stays. */
  target: [position: [number, number, number] | null]
}>()
const { session, can, pick, open } = usePanel()

const AXES = ['X', 'Y', 'Z'] as const
type Vital = Exclude<keyof PlayerVitals, 'displayName' | 'userId'>
const VITALS: { label: string; value: Vital; max: Vital; best: 'full' | 'empty'; icon: Component; color: string }[] = [
  { label: 'Water', value: 'thirst', max: 'maxThirst', best: 'full', icon: Droplet, color: '#4f9bd3' },
  { label: 'Food', value: 'hunger', max: 'maxHunger', best: 'full', icon: Drumstick, color: '#d98f45' },
  { label: 'Radiation', value: 'rads', max: 'maxRads', best: 'empty', icon: Radiation, color: '#cfc046' },
  { label: 'Bleeding', value: 'bleed', max: 'maxBleed', best: 'empty', icon: HeartCrack, color: '#d9574c' },
]

const entity = shallowRef<Entity | null>(null)
/** What the fields hold. Only sent with Save. */
const draft = ref<Entity | null>(null)
const problem = ref('')
const isBusy = ref(false)
const canEdit = computed(() => can('entities_edit'))
const title = computed(() => entity.value?.player?.displayName || (entity.value && titleOf(entity.value.shortName)) || `Entity ${props.netId}`)

/** Only the fields that are saved. */
const essence = (x: Entity) => JSON.stringify([x.owner, x.skin, x.position, x.rotation, x.combat, x.player])
const isChanged = computed(() => !!entity.value && !!draft.value && essence(entity.value) !== essence(draft.value))

/** Two decimals are plenty to read and edit. The server sends 51.209999084472656. */
const tidy = (x: Entity) => JSON.parse(JSON.stringify(x, (_, value) => (typeof value === 'number' ? Math.round(value * 100) / 100 : value))) as Entity

const root = useTemplateRef('root')
const place = computed(() => entity.value && worldPosition(entity.value))
const square = computed(() => (place.value && session.data.map ? gridSquare(place.value, session.data.map.info.worldSize) : ''))
/** For the console in the game. */
const teleport = computed(() => (place.value ? `teleportpos (${place.value.join(',')})` : ''))

/** The entity with what is attached to it, like the modules of a car. */
const parts = computed(() => {
  if (!entity.value) return []
  const children = entity.value.children.filter((x) => !x.player).slice(0, 60)
  return [{ paths: modelPaths(entity.value), position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] }, ...children.map((x) => ({ paths: modelPaths(x), position: x.position, rotation: x.rotation }))]
})

/** Scientists and the like are players too, without a Steam account. */
const isPerson = computed(() => /^7656\d{13}$/.test(entity.value?.player?.userId ?? ''))
/** Scientists are drawn as a player in the suit the game gives them. */
const outfit = computed(() => entity.value && !isPerson.value && outfitOf(entity.value))
/** Short names of what they wear, null while that's on its way. */
const clothing = shallowRef<string[] | null>(null)
async function lookAtClothes() {
  if (clothing.value || !isPerson.value) return
  clothing.value = can('players_inventory') ? await inventory(session.link, entity.value!.player!.userId).then((x) => x.wear.map((item) => item.shortName), () => []) : []
}

async function refresh() {
  problem.value = ''
  try {
    const next = tidy(await entityDetails(session.link, props.netId))
    // The answer to an earlier question can come in late.
    if (next.netId !== props.netId) return
    take(next)
    void lookInside()
    void lookAtClothes()
  } catch (error) {
    problem.value = messageOf(error)
  }
}

function take(next: Entity) {
  entity.value = next
  draft.value = structuredClone(next)
  emit('seen', next, worldPosition(next))
}

onMounted(() => {
  root.value?.focus({ preventScroll: true })
  void refresh()
})

/** Things drive and walk around. What is being edited is left alone. */
usePoll(async () => {
  if (!entity.value || isBusy.value || isChanged.value || problem.value) return
  const next = tidy(await entityDetails(session.link, props.netId))
  if (next.netId === props.netId && !isBusy.value && !isChanged.value && JSON.stringify(next) !== JSON.stringify(entity.value)) take(next)
}, 3000)

/** What is in a box, a corpse or a dropped bag. */
const containers = shallowRef<ItemContainer[]>([])
async function lookInside() {
  if (!can('players_inventory') || entity.value?.player) return
  // Older servers don't answer this.
  containers.value = await entityContainers(session.link, props.netId).catch(() => [])
  if (containers.value.length) loadItems()
}

const undo = () => (draft.value = structuredClone(entity.value))

/** What the fields are about to change, in words, each with a way back. */
const edits = computed(() => {
  const list: { label: string; text: string; undo: () => void }[] = []
  const [now, next] = [entity.value, draft.value]
  if (!now || !next) return list
  const say = (x: number | string) => (x === '' ? 'nothing' : typeof x === 'number' ? number(x) : x)
  const compare = <T extends object>(label: string, from: T | null, to: T | null, key: keyof T & string) => {
    if (from && to && from[key] !== to[key]) list.push({ label, text: `${say(from[key] as number)} → ${say(to[key] as number)}`, undo: () => (to[key] = from[key]) })
  }
  compare('Health', now.combat, next.combat, 'health')
  compare('Most health', now.combat, next.combat, 'maxHealth')
  for (const { label, value, max } of VITALS) {
    compare(label, now.player, next.player, value)
    compare(`Most ${label.toLowerCase()}`, now.player, next.player, max)
  }
  if (now.position.some((x, i) => x !== next.position[i])) {
    const metres = Math.hypot(...now.position.map((x, i) => x - Number(next.position[i])))
    const to = target.value && session.data.map ? `, to ${gridSquare(target.value, session.data.map.info.worldSize)}` : ''
    list.push({ label: 'Moves', text: `${metres < 10 ? Math.round(metres * 100) / 100 : number(Math.round(metres))} m${to}`, undo: () => (next.position = [...now.position]) })
  }
  if (now.rotation.some((x, i) => x !== next.rotation[i])) list.push({ label: 'Turns', text: now.rotation[1] !== next.rotation[1] ? `${say(now.rotation[1])}° → ${say(next.rotation[1])}°` : 'tilted', undo: () => (next.rotation = [...now.rotation]) })
  if (now.owner !== next.owner) list.push({ label: 'Owner', text: next.owner === '0' ? 'no one' : (nameOf(next.owner) ?? next.owner), undo: () => (next.owner = now.owner) })
  if (now.skin !== next.skin) list.push({ label: 'Skin', text: next.skin || 'nothing', undo: () => (next.skin = now.skin) })
  return list
})
const nameOf = (steamId: string) => [...(session.data.players?.online ?? []), ...(session.data.players?.sleeping ?? [])].find((x) => x.steamId === steamId)?.name

/** Where it goes in the world, while the fields say something else than the server. */
const target = computed(() => {
  const [now, next] = [entity.value, draft.value]
  if (!now || !next || !next.position.every((x) => typeof x === 'number') || now.position.every((x, i) => x === next.position[i])) return null
  return worldPosition(next)
})
watch(target, (now, before) => now?.join() !== before?.join() && emit('target', now))
onBeforeUnmount(() => {
  emit('target', null)
  emit('update:isMoving', false)
})

/** Moved across the map with the height it had. */
const isHeightOld = computed(() => {
  const [now, next] = [entity.value, draft.value]
  return !!target.value && now!.position[1] === next!.position[1] && Math.hypot(now!.position[0] - next!.position[0], now!.position[2] - next!.position[2]) > 5
})

function moveTo({ x, z }: { x: number; z: number }) {
  if (!draft.value || draft.value.parent) return
  const round = (value: number) => Math.round(value * 100) / 100
  draft.value.position = [round(x), draft.value.position[1], round(z)]
}
defineExpose({ moveTo })

/** One step back at a time. What isn’t saved is never thrown away this easily. */
function escape() {
  if (props.isMoving) emit('update:isMoving', false)
  else if (!edits.value.length) emit('close')
}

type Numbers = number[] | Record<string, number>
const entriesOf = (x: Numbers) => Object.entries(x) as [string, number][]
const valueOf = (x: Numbers, key: string) => (x as Record<string, number>)[key]

/** The groups of numbers that can be edited. */
const PARTS: ((x: Entity) => Numbers | null | undefined)[] = [(x) => x.position, (x) => x.rotation, (x) => x.combat as Numbers | null, (x) => vitalsOf(x)]
const vitalsOf = (x: Entity) => x.player && Object.fromEntries(VITALS.flatMap(({ value, max }) => [value, max]).map((key) => [key, x.player![key]]))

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
  if (next.player) for (const { value, max } of VITALS) next.player[value] = Math.min(next.player[value], next.player[max])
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
  <section ref="root" class="details" tabindex="-1" :aria-label="title" @keydown.esc.stop="escape">
    <header>
      <button type="button" class="back" @click="emit('close')"><ArrowLeft :size="16" /> List</button>
      <h2 class="ellipsis" :title="title">{{ title }}</h2>
      <span v-if="square" class="tag">{{ square }}</span>
    </header>
    <div v-if="problem && !entity" class="state">
      <p class="muted">It may be gone. The server only answers for things that exist.</p>
      <button type="button" class="button small" @click="refresh">Try again</button>
    </div>
    <p v-else-if="!entity || !draft" class="state muted" role="status">Loading</p>
    <form v-else @submit.prevent="saveDraft">
      <PlayerFigure v-if="isPerson" class="figure" :steam-id="entity.player!.userId" :name="title" :clothing="clothing" />
      <PlayerFigure v-else-if="outfit" class="figure" :steam-id="entity.player?.userId || entity.netId" :name="title" :clothing="outfit" />
      <PrefabModel v-else class="look" :parts="parts" :name="title" :prefab-id="entity.prefabId" />

      <div class="finders">
        <button type="button" @click="emit('show', place!)"><Crosshair :size="16" />Show on map</button>
        <button type="button" @click="emit('similar', entity.prefabId)"><LayoutGrid :size="16" />All like this</button>
        <button type="button" :disabled="!canFilter" :title="canFilter ? undefined : 'Needs a newer Carbon on the server'" @click="emit('around', place!)"><Radar :size="16" />What’s around it</button>
        <button v-if="entity.owner !== '0'" type="button" :disabled="!canFilter" :title="canFilter ? undefined : 'Needs a newer Carbon on the server'" @click="emit('owned', entity.owner)"><UserRound :size="16" />Owner’s things</button>
      </div>

      <fieldset v-if="draft.combat || draft.player" class="vitals" :disabled="isBusy">
        <VitalBar v-if="draft.combat" v-model="draft.combat.health" v-model:max="draft.combat.maxHealth" label="Health" :icon="Heart" color="#8ab84a" best="full" :now="entity.combat!.health" :can-edit="canEdit" />
        <template v-if="draft.player">
          <VitalBar v-for="{ label, value, max, best, icon, color } in VITALS" :key="value" v-model="draft.player[value]" v-model:max="draft.player[max]" :label="label" :icon="icon" :color="color" :best="best" :now="entity.player![value]" :can-edit="canEdit" />
        </template>
      </fieldset>
      <dl class="facts numbers">
        <dt>Kind</dt>
        <dd>{{ categoryOf(entity).label }}, {{ entity.type }}</dd>
        <template v-if="entity.owner !== '0'">
          <dt>Owner</dt>
          <dd><button v-if="can('players_view')" type="button" class="link" @click="open('players', entity.owner)">{{ ownerName || entity.owner }}</button><template v-else>{{ ownerName || entity.owner }}</template></dd>
        </template>
        <dt>Place</dt>
        <dd class="with-copy">{{ place!.map((x) => Math.round(x * 10) / 10).join(', ') }}<CopyButton :text="teleport" label="Copy the command that teleports you there" /></dd>
        <dt>Net ID</dt>
        <dd class="with-copy">{{ entity.netId }}<CopyButton :text="entity.netId" label="Copy the net ID" /></dd>
        <dt>Prefab</dt>
        <dd class="mono">{{ entity.name }}</dd>
      </dl>
      <p v-if="entity.flags.length" class="flags"><span v-for="flag in entity.flags" :key="flag" class="tag">{{ flag }}</span></p>

      <div class="actions">
        <button v-if="entity.player && can('players_view')" type="button" class="button small" @click="open('players', entity.player.userId)">Player</button>
        <template v-if="canEdit">
          <button v-if="entity.combat" type="button" class="button small" :disabled="isBusy" @click="heal">{{ entity.player ? 'Heal and feed' : 'Repair' }}</button>
          <button type="button" class="button small danger" :disabled="isBusy" @click="kill">Kill</button>
        </template>
      </div>

      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <fieldset v-if="canEdit" class="edit" :disabled="isBusy">
        <div class="heading">
          <h3>Position</h3>
          <button v-if="hasMap && !entity.parent" type="button" class="button small" :aria-pressed="isMoving" @click="emit('update:isMoving', !isMoving)"><MapPin :size="15" />{{ isMoving ? 'Press a place on the map' : 'Pick on the map' }}</button>
        </div>
        <p v-if="entity.parent" class="small-text">Counted from the {{ titleOf(entity.parent.shortName).toLowerCase() }} it’s attached to.</p>
        <div class="three" role="group" aria-label="Position">
          <AxisField v-for="(axis, i) in AXES" :key="axis" v-model="draft.position[i]" :axis="axis" :label="`Position ${axis}`" :step="entity.parent ? 0.01 : 0.1" />
        </div>
        <p v-if="isHeightOld" class="small-text warning">The height, Y, is still from the old place. Check it, or this can end up under the ground.</p>

        <h3>Direction</h3>
        <HeadingDial v-model="draft.rotation[1]" :now="entity.rotation[1]" />
        <div class="three" role="group" aria-label="Rotation">
          <AxisField v-for="(axis, i) in AXES" :key="axis" v-model="draft.rotation[i]" :axis="axis" :label="`Rotation ${axis}`" :step="0.5" />
        </div>

        <h3>Owner</h3>
        <OwnerField v-model="draft.owner" />

        <div class="heading">
          <h3><label for="entity-skin">Skin</label></h3>
          <a v-if="/^[1-9]\d{6,}$/.test(draft.skin)" class="link small-text" :href="`https://steamcommunity.com/sharedfiles/filedetails/?id=${draft.skin}`" target="_blank" rel="noopener">On the Workshop <ExternalLink :size="13" /></a>
        </div>
        <input id="entity-skin" v-model.trim="draft.skin" class="field numbers" inputmode="numeric" pattern="\d+" title="A whole number, 0 for none" required />
      </fieldset>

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
            <button type="button" class="link" @click="pick(entity.parent.netId)">{{ titleOf(entity.parent.shortName) }}</button> <span class="small-text">it sits on this</span>
          </li>
          <li v-for="child in entity.children" :key="child.netId">
            <button type="button" class="link" @click="pick(child.netId)">{{ titleOf(child.shortName) }}</button> <span class="small-text numbers">{{ child.netId }}</span>
          </li>
        </ul>
      </section>

      <div v-if="edits.length" class="save" role="group" aria-label="Changes that aren’t saved">
        <ul>
          <li v-for="edit in edits" :key="edit.label" class="numbers">
            <span><b>{{ edit.label }}</b> {{ edit.text }}</span><button type="button" :aria-label="`Undo ${edit.label.toLowerCase()}`" title="Undo" :disabled="isBusy" @click="edit.undo"><X :size="13" /></button>
          </li>
        </ul>
        <button type="submit" class="button small primary" :disabled="isBusy">{{ isBusy ? 'Saving' : 'Save' }}</button>
        <button type="button" class="button small quiet" :disabled="isBusy" @click="undo">Undo all</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.details {
  overflow-y: auto;
  background: var(--surface);
}

.details:focus-visible {
  outline: none;
}

header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 6px 16px 6px 8px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.back {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  min-height: 32px;
  padding: 0 8px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13.5px;
}

.back:hover {
  background: var(--raised);
  color: var(--text);
}

h2 {
  flex: 1;
  font-size: 17px;
}

form {
  padding: 0 16px 28px;
}

.look,
.figure {
  margin: 0 -16px;
}

.figure {
  height: 340px;
}

.finders {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin: 14px 0;
}

.finders button {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 11px;
  border-radius: var(--radius);
  background: var(--raised);
  font-size: 13.5px;
  font-weight: 540;
  text-align: left;
}

.finders button:hover:not(:disabled) {
  color: var(--ember-hover);
}

.finders button:disabled {
  opacity: 0.5;
}

.finders svg {
  flex: none;
  color: var(--muted);
}

.vitals {
  gap: 7px;
  margin-bottom: 16px;
}

.edit {
  gap: 8px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.edit h3:not(:first-child) {
  margin-top: 12px;
}

.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 32px;
}

.heading:not(:first-child) {
  margin-top: 8px;
}

.heading h3:not(:first-child) {
  margin: 0;
}

.warning {
  color: var(--warn);
}

.state {
  display: grid;
  justify-items: start;
  gap: 12px;
  margin: 20px 16px;
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

.flags,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}

fieldset {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
  padding: 0;
  border: 0;
}

fieldset:disabled {
  opacity: 0.6;
}

.three {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

/* Stays in sight for as long as something isn't saved. */
.save {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 20px -16px -28px;
  padding: 12px 16px;
  border-top: 1px solid var(--line-strong);
  background: var(--raised);
}

.save ul {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  width: 100%;
  max-height: 96px;
  margin: 0 0 4px;
  overflow-y: auto;
}

.save li {
  display: flex;
  align-items: center;
  padding-left: 9px;
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--muted);
  font-size: 13px;
}

.save li b {
  color: var(--text);
  font-weight: 560;
}

.save li button {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  color: var(--muted);
}

.save li button:hover {
  color: var(--text);
}

.problem {
  margin-top: 12px;
  color: var(--bad);
}

form > section {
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
