<script setup lang="ts">
import { RefreshCw, Search, SlidersHorizontal } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import SortHead from '../../lib/SortHead.vue'
import type { Sort } from '../../lib/sort'
import { replaceAddress } from '../../lib/address'
import VirtualList from '../lib/VirtualList.vue'
import type { ListMessage } from './list.worker'
import ServerDetails from './ServerDetails.vue'
import { CONTINENTS, filtersFrom, findServers, NO_FILTERS, queryOf, SORTS, TAGS, TURNED, type Server } from './servers'

const servers = shallowRef<Server[]>([])
const updated = ref(0)
const problem = ref('')
const isLoading = ref(false)
const selected = shallowRef<Server | null>(null)
const areFiltersOpen = ref(false)
const now = ref(Date.now())
const filters = reactive(filtersFrom(location.search))

let worker: Worker | undefined

function load() {
  worker?.terminate()
  isLoading.value = true
  problem.value = ''
  const incoming: Server[] = []
  const current = new Worker(new URL('./list.worker.ts', import.meta.url), { type: 'module' })
  worker = current

  const finish = () => {
    isLoading.value = false
    current.terminate()
  }
  current.onmessage = ({ data }: MessageEvent<ListMessage>) => {
    if (data.kind === 'servers') return void incoming.push(...data.servers)
    if (data.kind === 'done') {
      servers.value = incoming
      updated.value = data.updated
      now.value = Date.now()
    } else problem.value = data.problem
    finish()
  }
  current.onerror = () => {
    problem.value = 'The server list couldn’t be loaded. Try again.'
    finish()
  }
}

const found = computed(() => findServers(servers.value, filters))
const carbonCount = computed(() => servers.value.filter((x) => x.framework === 'carbon').length)
const playerCount = computed(() => found.value.reduce((sum, x) => sum + x.players, 0))
const active = computed(() => (['region', 'map', 'wipe', 'type', 'rust', 'min', 'max'] as const).filter((key) => filters[key] !== '').length)
const isFiltered = computed(() => active.value > 0 || filters.search !== '' || filters.isHidingEmpty)

const versions = computed(() => {
  const counts = new Map<number, number>()
  for (const x of servers.value) if (x.rust && (filters.isAll || x.framework === 'carbon')) counts.set(x.rust, (counts.get(x.rust) ?? 0) + 1)
  if (filters.rust && !counts.has(Number(filters.rust))) counts.set(Number(filters.rust), 0)
  return [...counts].sort((a, b) => b[0] - a[0])
})

const tagOptions = (group: 'wipe' | 'type') => Object.entries(TAGS).filter(([, tag]) => tag.group === group)

function reset() {
  Object.assign(filters, NO_FILTERS, { isAll: filters.isAll, sort: filters.sort, isTurned: filters.isTurned })
}

/** The headings do the same as the choice above the list, which also has orders without a column. */
const sort = computed<Sort>(() => ({
  columns: { name: { label: 'Server' }, wiped: { label: 'Map started' }, players: { label: 'Players' } },
  key: filters.sort,
  isDown: (filters.sort !== 'name') !== filters.isTurned,
  press(key) {
    const isPressedAgain = filters.sort === key
    // The third press goes back to how the list started.
    filters.sort = isPressedAgain && filters.isTurned ? NO_FILTERS.sort : (key as typeof filters.sort)
    filters.isTurned = isPressedAgain && !filters.isTurned
  },
}))

const countries = new Intl.DisplayNames(['en'], { type: 'region' })
function countryName(code: string) {
  try {
    return countries.of(code) ?? code
  } catch {
    return code
  }
}

function ago(seconds: number) {
  const minutes = Math.max(0, Math.round((now.value / 1000 - seconds) / 60))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`
  return `${Math.round(minutes / 1440)} days ago`
}

const detail = (x: Server) => [countryName(x.country), x.map].filter(Boolean).join(' · ')
const fill = (x: Server) => (x.maxPlayers ? Math.min(1, x.players / x.maxPlayers) : 0)

let writing: ReturnType<typeof setTimeout> | undefined
watch(filters, () => {
  clearTimeout(writing)
  // Browsers limit how often a page may change its address.
  writing = setTimeout(() => {
    const query = queryOf(filters)
    replaceAddress(`${location.pathname}${query && `?${query}`}${location.hash}`)
  }, 250)
})

let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  load()
  clock = setInterval(() => (now.value = Date.now()), 30_000)
})
onBeforeUnmount(() => {
  worker?.terminate()
  clearInterval(clock)
  clearTimeout(writing)
})
</script>

<template>
  <div class="browser">
    <div class="first">
      <div class="segments" role="group" aria-label="Which servers">
        <button type="button" :aria-pressed="!filters.isAll" @click="filters.isAll = false">Running Carbon</button>
        <button type="button" :aria-pressed="filters.isAll" @click="filters.isAll = true">All servers</button>
      </div>
      <label class="search">
        <Search :size="16" />
        <span class="sr-only">Search by name, map or address</span>
        <input v-model="filters.search" class="field" type="search" placeholder="Name, map or IP" autocomplete="off" spellcheck="false" />
      </label>
      <button type="button" class="button more" :aria-expanded="areFiltersOpen" aria-controls="server-filters" @click="areFiltersOpen = !areFiltersOpen">
        <SlidersHorizontal :size="16" /> Filters<template v-if="active"> ({{ active }})</template>
      </button>
    </div>

    <div id="server-filters" class="filters" :class="{ open: areFiltersOpen }">
      <label>
        Region
        <select v-model="filters.region" class="field">
          <option value="">Anywhere</option>
          <option v-for="(name, code) in CONTINENTS" :key="code" :value="code">{{ name }}</option>
        </select>
      </label>
      <label>
        Wipes
        <select v-model="filters.wipe" class="field">
          <option value="">Any time</option>
          <option v-for="[code, tag] in tagOptions('wipe')" :key="code" :value="code">{{ tag.name }}</option>
        </select>
      </label>
      <label>
        Listed as
        <select v-model="filters.type" class="field">
          <option value="">Anything</option>
          <option v-for="[code, tag] in tagOptions('type')" :key="code" :value="code">{{ tag.name }}</option>
        </select>
      </label>
      <label>
        Rust version
        <select v-model="filters.rust" class="field">
          <option value="">Any</option>
          <option v-for="[version, count] in versions" :key="version" :value="String(version)">{{ version }} ({{ count.toLocaleString('en') }})</option>
        </select>
      </label>
      <label>Map<input v-model="filters.map" class="field" type="text" placeholder="Any" autocomplete="off" spellcheck="false" /></label>
      <fieldset>
        <legend>Players</legend>
        <input :value="filters.min" class="field" type="number" min="0" placeholder="From" aria-label="At least this many players" @input="filters.min = ($event.target as HTMLInputElement).value" />
        <input :value="filters.max" class="field" type="number" min="0" placeholder="To" aria-label="At most this many players" @input="filters.max = ($event.target as HTMLInputElement).value" />
      </fieldset>
    </div>

    <div class="status">
      <p aria-live="polite">
        <template v-if="servers.length">
          <strong>{{ found.length.toLocaleString('en') }}</strong>
          {{ found.length === 1 ? 'server' : 'servers' }}<template v-if="!filters.isAll && !isFiltered"> running Carbon</template
          ><template v-if="isFiltered"> of {{ (filters.isAll ? servers.length : carbonCount).toLocaleString('en') }}</template
          >, {{ playerCount.toLocaleString('en') }} players
        </template>
        <template v-else-if="isLoading">Loading the server list, about 3 MB</template>
      </p>
      <button v-if="isFiltered" type="button" class="button small quiet" @click="reset">Clear filters</button>
      <span class="space" />
      <label class="check"><input v-model="filters.isHidingEmpty" type="checkbox" /> Hide empty</label>
      <label class="sort">
        <span class="sr-only">Sort by</span>
        <select v-model="filters.sort" class="field" @change="filters.isTurned = false">
          <option v-for="(name, key) in SORTS" :key="key" :value="key">{{ filters.isTurned && filters.sort === key ? TURNED[key] : name }}</option>
        </select>
      </label>
      <button type="button" class="button refresh" :disabled="isLoading" @click="load"><RefreshCw :size="15" :class="{ spins: isLoading }" /> {{ isLoading ? 'Loading' : 'Refresh' }}</button>
      <small v-if="updated" :title="new Date(updated * 1000).toLocaleString('en-GB')">Updated {{ ago(updated) }}</small>
    </div>

    <p v-if="problem" class="problem" role="alert">{{ problem }}<template v-if="servers.length"> The list below is the one from before.</template></p>

    <div v-if="found.length" class="list" role="table" aria-label="Servers" :aria-rowcount="found.length + 1">
      <div role="row" class="heads">
        <SortHead :sort="sort" by="name" /><SortHead class="started" :sort="sort" by="wiped" is-right /><SortHead :sort="sort" by="players" is-right /><span role="columnheader"><span class="sr-only">Copy</span></span>
      </div>
      <VirtualList :items="found" :row-height="68" :item-key="(x) => x.address">
        <template #default="{ item: x }">
          <div class="server">
            <div role="cell" class="about">
              <button type="button" class="name" @click="selected = x">{{ x.name }}</button>
              <small>{{ detail(x) }}<span v-if="x.started" class="started-too"> · map started {{ ago(x.started) }}</span></small>
            </div>
            <div role="cell" class="started">{{ x.started ? ago(x.started) : '' }}</div>
            <div role="cell" class="players" :class="{ none: !x.players }">
              <span
                ><strong>{{ x.players.toLocaleString('en') }}</strong> / {{ x.maxPlayers.toLocaleString('en') }}</span
              >
              <span class="bar" aria-hidden="true"><span :style="{ width: `${fill(x) * 100}%` }" /></span>
            </div>
            <div role="cell" class="copy"><CopyButton :text="`client.connect ${x.address}`" :label="`Copy the connect command for ${x.name}`" /></div>
          </div>
        </template>
      </VirtualList>
    </div>
    <p v-else-if="servers.length" class="empty">No server matches. <button type="button" class="button small" @click="reset">Clear filters</button></p>

    <ServerDetails v-if="selected" :key="selected.address" :server="selected" :country="countryName(selected.country)" @close="selected = null" />
  </div>
</template>

<style scoped>
.browser {
  margin-top: 28px;
}

.first,
.status {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}

.search {
  position: relative;
  flex: 1 1 220px;
}

.search svg {
  position: absolute;
  top: 12px;
  left: 12px;
  color: var(--faint);
}

.search .field {
  padding-left: 36px;
}

.more {
  display: none;
}

.filters {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr)) minmax(0, 1.2fr);
  gap: 12px;
  margin-top: 16px;
}

.filters label,
legend {
  color: var(--muted);
  font-size: 13.5px;
}

.filters .field {
  margin-top: 4px;
  color: var(--text);
}

fieldset {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  padding: 0;
}

.status {
  margin-top: 22px;
  padding-bottom: 12px;
  color: var(--muted);
  font-size: 14.5px;
}

.status p {
  margin: 0;
}

.status strong {
  color: var(--text);
}

.status small {
  color: var(--faint);
  font-size: 13.5px;
}

.space {
  flex: 1;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
}

.check input {
  accent-color: var(--ember);
}

.sort .field {
  width: auto;
}

.spins {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.problem {
  margin: 4px 0 16px;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--bad);
  border-radius: 0 var(--radius) var(--radius) 0;
  background: var(--surface);
}

.list {
  border-top: 1px solid var(--line-strong);
}

.heads,
.server {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 110px 132px 32px;
  gap: 20px;
  align-items: center;
}

.heads {
  position: relative;
  height: 36px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 540;
}

.started {
  color: var(--muted);
  font-size: 14.5px;
  text-align: right;
}

.heads .started {
  font-size: inherit;
}

.started-too {
  display: none;
}

.server {
  position: relative;
  height: 100%;
  border-bottom: 1px solid var(--line);
}

.server:hover {
  background: var(--surface);
}

.about {
  min-width: 0;
}

.name,
.about small {
  display: block;
  overflow: hidden;
  max-width: 100%;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.name {
  font-size: 16px;
  font-weight: 580;
  line-height: 1.45;
}

.name::after {
  position: absolute;
  inset: 0;
  content: '';
}

.name:focus-visible {
  outline: none;
}

.name:focus-visible::after {
  outline: 2px solid var(--ember);
  outline-offset: -2px;
}

.about small {
  color: var(--faint);
  font-size: 13.5px;
  line-height: 1.5;
}

.players {
  color: var(--muted);
  font-size: 14.5px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.players strong {
  color: var(--text);
}

.players.none strong {
  color: var(--faint);
}

.bar {
  display: block;
  height: 3px;
  margin-top: 5px;
  background: var(--raised);
}

.bar span {
  display: block;
  height: 100%;
  background: var(--ember);
}

.copy {
  position: relative;
}

.empty {
  padding: 40px 0;
  border-top: 1px solid var(--line-strong);
  color: var(--muted);
}

@media (max-width: 960px) {
  .filters {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .more {
    display: inline-flex;
  }

  .filters {
    display: none;
    grid-template-columns: 1fr 1fr;
  }

  .filters.open {
    display: grid;
  }

  .status p {
    flex-basis: 100%;
  }

  .space {
    display: none;
  }

  .heads,
  .server {
    grid-template-columns: minmax(0, 1fr) 84px 32px;
    gap: 12px;
  }

  .started {
    display: none;
  }

  .started-too {
    display: inline;
  }

  .players {
    font-size: 13.5px;
  }
}
</style>
