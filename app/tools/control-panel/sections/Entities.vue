<script setup lang="ts">
import { ArrowLeft, MapPin, Radar, RotateCw, UserRound, X } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import type { Entity, EntityKind, EntityPlace } from '../../server/calls'
import EntityMap, { type Bounds } from '../entities/EntityMap.vue'
import { CATEGORIES, categoryOf, titleOf } from '../entities/kinds'
import { MAX_PLACES, useEntities } from '../entities/use-entities'
import { number, plural } from '../format'
import { gridSquare } from '../map3d/world/places'
import { usePanel } from '../panel'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'
import EntityPanel from './EntityPanel.vue'

const EXAMPLES = ['cupboard', 'turret', 'minicopter', 'crate']
const DISTANCES = [10, 25, 50, 100, 250, 500]
/** How near a monument something is to say so, in metres. */
const NEAR = 170

const { session, detail, can, pick } = usePanel()
const { search, category, opened, openedKind, filter, isOlder, kinds, kindById, counts, shown, places, total, isLoading, problem, refresh, forget, update } = useEntities()
const map = useTemplateRef('map')
const panel = useTemplateRef('panel')
const hasMap = can('map_view')

const worldSize = computed(() => session.data.map?.info.worldSize ?? 0)
const squareOf = (position: EntityPlace['position']) => (worldSize.value ? gridSquare(position, worldSize.value) : '')

/** The picture of a prefab, unless there is none. */
const missing = ref(new Set<number>())

// ---------- People ----------

onMounted(() => {
  if (can('players_view') && !session.data.players) void session.refreshPlayers().catch(() => {})
})
const people = computed(() => new Map([...(session.data.players?.online ?? []), ...(session.data.players?.sleeping ?? [])].map((x) => [x.steamId, x])))
const nameOf = (steamId: string) => people.value.get(steamId)?.name || steamId
/** Someone's name in the search leads to what they own. */
const suggested = computed(() => {
  const needle = search.value.trim().toLowerCase()
  if (needle.length < 2 || isOlder.value) return []
  const found = [...people.value.values()].filter((x) => x.name.toLowerCase().includes(needle) || x.steamId === needle).map((x) => x.steamId)
  if (/^7656\d{13}$/.test(needle) && !found.length) found.push(needle)
  return found.slice(0, 3)
})
const netId = computed(() => (/^\d{1,16}$/.test(search.value.trim()) ? search.value.trim() : ''))

function showOwner(steamId: string) {
  search.value = ''
  category.value = ''
  opened.value = null
  filter.owner = steamId
  if (detail.value) pick('')
  map.value?.showAll()
}

// ---------- A part of the map ----------

const isPlacing = ref(false)
/** The open entity is getting another place. */
const isMoving = ref(false)
const target = shallowRef<EntityPlace['position'] | null>(null)
const distance = ref(50)

function lookAround(x: number, z: number) {
  isPlacing.value = false
  search.value = ''
  category.value = ''
  opened.value = null
  filter.area = { x, z, radius: distance.value }
  if (detail.value) pick('')
  map.value?.show([x, 0, z], distance.value * 5)
}

function press(at: { x: number; z: number }) {
  if (!isMoving.value) return lookAround(at.x, at.z)
  isMoving.value = false
  panel.value?.moveTo(at)
}

function setDistance(value: number) {
  distance.value = value
  if (filter.area) filter.area = { ...filter.area, radius: value }
}

const bounds = shallowRef<Bounds | null>(null)
const isOnlyOnScreen = ref(false)

// ---------- What is listed ----------

const monuments = computed(() => session.data.map?.info.monuments.map((x) => ({ label: x.label.replace(/\s+/g, ' ').trim(), x: (x.x - 0.5) * worldSize.value, z: (x.y - 0.5) * worldSize.value })) ?? [])

function near([x, , z]: EntityPlace['position']) {
  let best = ''
  let away = NEAR
  for (const monument of monuments.value) {
    const next = Math.hypot(monument.x - x, monument.z - z)
    if (next < away) [best, away] = [monument.label, next]
  }
  return best
}

type PlaceRow = EntityPlace & { id: string; square: string }
/** An owner, or else what it is near to. */
const labelOf = (x: EntityPlace) => (x.owner !== '0' ? nameOf(x.owner) : near(x.position))
const placeSort = useSort<PlaceRow, 'square' | 'owner' | 'netId'>(
  {
    square: { label: 'Square', value: (x) => x.square },
    owner: { label: 'Owner or place', value: labelOf },
    netId: { label: 'Net ID', value: (x) => x.netId },
  },
  'square'
)
const kindSort = useSort<EntityKind, 'name' | 'count'>({
  name: { label: 'Kind', value: (x) => titleOf(x.shortName) },
  count: { label: 'Count', value: (x) => x.count, isDown: true },
})
const rows = computed(() => {
  if (!openedKind.value) return []
  const limits = isOnlyOnScreen.value ? bounds.value : null
  return placeSort.apply(places.value
    .filter(({ position: [x, , z], prefabId }) => prefabId === opened.value && (!limits || (x >= limits.west && x <= limits.east && z >= limits.south && z <= limits.north)))
    .map((x) => ({ ...x, id: x.netId, square: squareOf(x.position) })))
})
const kindRows = computed(() => kindSort.apply(shown.value).map((x) => ({ ...x, id: x.prefabId })))
const categories = computed(() => CATEGORIES.filter((x) => counts.value.has(x.id) || x.id === category.value))
const isTooMany = computed(() => !openedKind.value && !isOlder.value && total.value > MAX_PLACES)

/** One of a kind needs no list. */
function openKind(kind: EntityKind) {
  const only = kind.count === 1 && places.value.find((x) => x.prefabId === kind.prefabId)
  if (only) return choose(only)
  isOnlyOnScreen.value = false
  opened.value = kind.prefabId
}

function choose(place: EntityPlace) {
  pick(place.netId)
  map.value?.show(place.position)
}

/** Everything typed and filtered, back to the whole world. */
function clear() {
  search.value = ''
  category.value = ''
  filter.owner = undefined
  filter.area = undefined
}

// ---------- On the map ----------

const hovered = ref('')
const colorOf = (place: EntityPlace) => {
  const kind = kindById.value.get(place.prefabId) ?? (place.netId === selected.value?.netId ? selected.value.kind : undefined)
  return kind ? categoryOf(kind).color : '#ffffff'
}
const describe = (place: EntityPlace) => ({
  title: titleOf((kindById.value.get(place.prefabId) ?? selected.value?.kind)?.shortName ?? 'Entity'),
  text: [squareOf(place.position), place.owner !== '0' && nameOf(place.owner)].filter(Boolean).join(', '),
})

/** The open entity, wherever it is by now. It doesn't have to be in the list. */
const seen = shallowRef<(EntityPlace & { kind: { name: string; type: string; shortName: string } }) | null>(null)
const selected = computed(() => (seen.value?.netId === detail.value ? seen.value : null))
let shownOnMap = ''
function see(entity: Entity, position: EntityPlace['position']) {
  seen.value = { netId: entity.netId, prefabId: entity.prefabId, owner: entity.owner, position, kind: entity }
  update(entity.netId, position, entity.owner)
  // One that was opened from a link or another page is still to be found.
  if (shownOnMap === entity.netId) return
  shownOnMap = entity.netId
  if (!places.value.some((x) => x.netId === entity.netId)) map.value?.show(position)
}

function showSimilar(prefabId: number) {
  clear()
  opened.value = prefabId
  pick('')
}
</script>

<template>
  <div class="finder" :class="{ plain: !hasMap }">
    <div class="side">
      <div class="browse" :inert="!!detail">
        <div class="top">
          <div class="line">
            <input v-model="search" type="search" class="field" placeholder="Find a thing, a player or a net ID" aria-label="Find entities by name, class, prefab, owner or net ID" autocapitalize="off" spellcheck="false" @keydown.enter="kindRows.length ? openKind(kindRows[0]) : netId && pick(netId)" />
            <button type="button" class="button small" title="Look again" aria-label="Look again" :disabled="isLoading" @click="refresh"><RotateCw :size="15" :class="{ spinning: isLoading }" /></button>
          </div>
          <div v-if="filter.owner || filter.area" class="line filters">
            <span v-if="filter.owner" class="filter"><UserRound :size="14" />Owned by {{ nameOf(filter.owner) }}<button type="button" aria-label="Of anyone" @click="filter.owner = undefined"><X :size="14" /></button></span>
            <span v-if="filter.area" class="filter"
              ><Radar :size="14" />Within
              <select :value="filter.area.radius" aria-label="Distance" @change="setDistance(Number(($event.target as HTMLSelectElement).value))">
                <option v-for="value in [...new Set([...DISTANCES, filter.area.radius])].sort((a, b) => a - b)" :key="value" :value="value">{{ value }} m</option>
              </select>
              of {{ squareOf([filter.area.x, 0, filter.area.z]) || 'there' }}<button type="button" aria-label="Anywhere" @click="search = search.includes(':') ? '' : search, (filter.area = undefined)"><X :size="14" /></button
            ></span>
          </div>
          <div v-if="categories.length > 1 || category" class="categories" role="group" aria-label="Category">
            <button v-for="item in categories" :key="item.id" type="button" :aria-pressed="category === item.id" :style="{ '--dot': item.color }" @click="(category = category === item.id ? '' : item.id), (opened = null)">
              <component :is="item.icon" :size="14" />{{ item.label }} <span class="numbers">{{ number(counts.get(item.id) ?? 0) }}</span>
            </button>
          </div>
        </div>

        <Notice v-if="problem && !kinds" title="That didn’t work" :text="problem"><button type="button" class="button small" @click="refresh">Try again</button></Notice>
        <Notice v-else-if="!kinds && isOlder && !isLoading" title="What are you looking for?" text="This server’s Carbon can only search, and gives 200 at most. A newer one lists everything in the world.">
          <button v-for="example in EXAMPLES" :key="example" type="button" class="button small" @click="search = example">{{ example }}</button>
        </Notice>
        <Notice v-else-if="!kinds" title="Looking around the world" is-loading />
        <template v-else-if="openedKind">
          <div class="crumb">
            <button type="button" class="back" @click="opened = null"><ArrowLeft :size="16" /> All kinds</button>
            <b class="ellipsis">{{ titleOf(openedKind.shortName) }}</b>
            <span class="numbers small-text" role="status">{{ rows.length < total ? `${number(rows.length)} of ${number(total)}` : number(total) }}</span>
          </div>
          <label v-if="hasMap" class="check only"><input v-model="isOnlyOnScreen" type="checkbox" />Only what the map shows</label>
          <p v-if="isOnlyOnScreen && !rows.length" class="small-text empty">None on this part of the map. Zoom out or move it.</p>
          <div v-if="rows.length > 1" class="list-head entity" role="group" aria-label="Order by">
            <SortHead :sort="placeSort" by="square" is-plain /><SortHead :sort="placeSort" by="owner" is-plain /><SortHead :sort="placeSort" by="netId" is-plain is-right />
          </div>
          <VirtualList :items="rows" :row-height="42" :label="titleOf(openedKind.shortName)" :order="placeSort.order">
            <template #default="{ item }">
              <button type="button" class="row-button entity" :class="{ hovered: item.netId === hovered }" @click="choose(item)" @pointerenter="hovered = item.netId" @pointerleave="hovered = ''" @focus="hovered = item.netId" @blur="hovered = ''">
                <span class="square">{{ item.square || '?' }}</span>
                <span class="name"
                  ><b class="ellipsis">{{ labelOf(item) || 'No owner' }}</b
                  ><small class="ellipsis numbers">{{ item.position.map((x) => Math.round(x)).join(' ') }}</small></span
                >
                <span class="numbers count">{{ item.netId }}</span>
              </button>
            </template>
          </VirtualList>
        </template>
        <template v-else>
          <div v-if="suggested.length || netId" class="suggested">
            <button v-for="steamId in suggested" :key="steamId" type="button" class="row-button" @click="showOwner(steamId)"><UserRound :size="16" />Everything <b>{{ nameOf(steamId) }}</b> owns</button>
            <button v-if="netId" type="button" class="row-button" @click="pick(netId)"><Radar :size="16" />Open the entity with net ID <b class="numbers">{{ netId }}</b></button>
          </div>
          <div v-if="kindRows.length > 1" class="list-head kinds" role="group" aria-label="Order by">
            <SortHead :sort="kindSort" by="name" is-plain /><SortHead :sort="kindSort" by="count" is-plain is-right />
          </div>
          <VirtualList v-if="kindRows.length" :items="kindRows" :row-height="41" label="Kinds of entities" :order="kindSort.order">
            <template #default="{ item }">
              <button type="button" class="row-button kind" :style="{ '--dot': categoryOf(item).color }" @click="openKind(item)">
                <span class="picture"
                  ><img v-if="!missing.has(item.prefabId)" :src="`https://cdn.carbonmod.gg/prefabs/${item.prefabId}.png`" alt="" loading="lazy" @error="missing.add(item.prefabId)" /><component :is="categoryOf(item).icon" v-else :size="20"
                /></span>
                <span class="name"
                  ><b class="ellipsis">{{ titleOf(item.shortName) }}</b
                  ><small class="ellipsis" :title="item.name">{{ item.type || item.shortName }}</small></span
                >
                <span class="numbers count">{{ number(item.count) }}</span>
              </button>
            </template>
          </VirtualList>
          <Notice v-else-if="!suggested.length && !netId" title="Nothing matches" :text="filter.owner || filter.area ? 'Nothing here fits. Look in the whole world instead?' : `Nothing in the world fits “${search.trim()}”.`"><button type="button" class="button small" @click="clear">Show everything</button></Notice>
        </template>
      </div>

      <EntityPanel
        v-if="detail"
        ref="panel"
        :key="detail"
        v-model:is-moving="isMoving"
        :has-map="hasMap"
        class="over"
        :net-id="detail"
        :owner-name="selected && selected.owner !== '0' ? nameOf(selected.owner) : ''"
        :can-filter="!isOlder"
        @close="pick('')"
        @killed="forget(detail)"
        @seen="see"
        @show="map?.show($event, 120)"
        @similar="showSimilar"
        @around="([x, , z]) => ((filter.owner = undefined), lookAround(x, z))"
        @owned="showOwner"
        @target="target = $event"
      />
    </div>

    <EntityMap v-if="hasMap" ref="map" :places="places" :color-of="colorOf" :describe="describe" :selected="selected" :hovered="hovered" :area="filter.area" :target="target" :is-placing="isPlacing || isMoving" @pick="pick" @hover="hovered = $event" @place="press" @view="bounds = $event">
      <button v-if="isMoving" type="button" class="button small" @click="isMoving = false"><MapPin :size="15" />Press where it should go<X :size="15" /></button>
      <button v-else-if="!isOlder" type="button" class="button small" :aria-pressed="isPlacing" @click="isPlacing = !isPlacing"><Radar :size="15" />{{ isPlacing ? 'Press a place on the map' : 'Look around a place' }}</button>
      <span v-if="isTooMany" class="hint" role="status">{{ number(total) }} are too many for the map. Pick a category or a kind.</span>
      <span v-else-if="places.length" class="hint numbers" role="status">{{ places.length < total ? `${number(places.length)} of ${number(total)} on the map` : `${plural(places.length, 'entity', 'entities')} on the map` }}</span>
    </EntityMap>
  </div>
</template>

<style scoped>
.finder {
  display: grid;
  grid-template-columns: minmax(280px, 340px) minmax(0, 1fr);
  height: 100%;
}

.finder.plain {
  grid-template-columns: minmax(0, 720px);
}

.side {
  position: relative;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--line);
}

.browse {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.browse > :deep(.virtual) {
  flex: 1;
}

.over {
  position: absolute;
  inset: 0;
  z-index: 1;
}

.top {
  display: grid;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
}

.line {
  display: flex;
  gap: 6px;
}

.line .field {
  flex: 1;
  min-width: 0;
}

.spinning {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}

.filters {
  flex-wrap: wrap;
}

.filter {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding: 0 2px 0 7px;
  border-radius: var(--radius);
  background: var(--raised);
  font-size: 12.5px;
}

.filter svg {
  color: var(--ember);
}

.filter button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
}

.filter button svg {
  color: var(--muted);
}

.filter select {
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-weight: 600;
}

.filter option {
  background: var(--raised);
}

.categories {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.categories button {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding: 0 6px;
  border-radius: var(--radius);
  background: var(--surface);
  font-size: 12.5px;
}

.categories svg,
.picture svg {
  color: var(--dot);
}

.categories span {
  color: var(--faint);
}

.categories button:hover {
  background: var(--raised);
}

.categories button[aria-pressed='true'] {
  background: var(--raised);
  box-shadow: inset 0 0 0 1.5px var(--dot);
}

.crumb {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 4px 4px;
}

.crumb b {
  flex: 1;
}

.back {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  min-height: 26px;
  padding: 0 6px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 12.5px;
}

.back:hover {
  background: var(--raised);
  color: var(--text);
}

.only {
  padding: 2px 10px 7px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 12.5px;
}

.empty {
  padding: 10px;
}

.suggested svg {
  flex: none;
  color: var(--ember);
}

.suggested .row-button {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.row-button,
.list-head {
  padding-inline: 10px;
}

.list-head {
  flex: none;
}

.kinds {
  display: flex;
  justify-content: space-between;
}

.kind,
.entity {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}

.list-head.entity {
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 14px;
}

.kind {
  padding-block: 4px;
}

.entity.hovered {
  background: var(--surface);
}

.picture {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius);
  background: var(--surface);
}

.picture img {
  width: 30px;
  height: 30px;
  object-fit: contain;
}

.square {
  font-weight: 620;
  font-variant-numeric: tabular-nums;
}

.name {
  min-width: 0;
}

.name b,
.name small {
  display: block;
}

.name b {
  font-weight: 560;
}

.name small {
  color: var(--faint);
  font-size: 12.5px;
}

.count {
  color: var(--muted);
  font-size: 12.5px;
}

.hint {
  padding: 5px 7px;
  border-radius: var(--radius);
  background: rgb(15 14 14 / 0.78);
  color: var(--text);
  font-size: 12.5px;
}

@media (max-width: 900px) {
  .finder {
    grid-template: 38% minmax(0, 1fr) / minmax(0, 1fr);
  }

  .finder.plain {
    grid-template-rows: minmax(0, 1fr);
  }

  .side {
    grid-row: 2;
    border-top: 1px solid var(--line);
    border-right: 0;
  }

  .plain .side {
    grid-row: 1;
  }

  .categories {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .categories button {
    flex: none;
  }
}
</style>
