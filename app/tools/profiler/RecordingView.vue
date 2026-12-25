<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { downloadText, toCsv } from '../lib/download'
import type { Recording } from './cprf'
import { formatBytes, formatPercent, formatTime } from './format'
import MetricTable from './MetricTable.vue'
import { CHANGE, COLUMNS, isPerSecond, rowsOf, withChange, type Row, type View } from './rows'

const props = defineProps<{ name: string; recording: Recording; earlier?: Recording }>()

const view = ref<View>('plugins')
const search = ref('')
const sort = ref('time')
const isAscending = ref(false)
const owner = ref<Row | null>(null)
const hasPlugins = computed(() => props.recording.assemblies.some((x) => x.kind === 'plugin'))
const isPluginsOnly = ref(true)

const isMerged = computed(() => !!props.earlier)
const perSecond = computed(() => isPerSecond(props.recording))
/** Only tracked code gets counted. */
const hasCalls = computed(() => props.recording.assemblies.some((x) => x.calls > 0))
const hasTimes = computed(() => props.recording.assemblies.some((x) => x.time !== 0))
const hasExceptions = computed(() => props.recording.assemblies.some((x) => x.exceptions !== 0))
const columns = computed(() => COLUMNS[view.value].filter((column) => column.key !== 'exceptions' || hasExceptions.value))

function rowsFor(which: View): Row[] {
  const now = rowsOf(props.recording, which, isMerged.value)
  return props.earlier ? withChange(now, rowsOf(props.earlier, which, true), COLUMNS[which][0].key) : now
}

const all = computed(() => rowsFor(view.value))
const shown = computed(() => {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean)
  return all.value.filter((row) => {
    if (view.value === 'methods' && owner.value) {
      if (row.owner !== owner.value.key) return false
    } else if (view.value !== 'types' && isPluginsOnly.value && hasPlugins.value && row.kind !== 'plugin') return false
    const text = `${row.title} ${row.full}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
})

/* ---------- What to say first ---------- */

const plugins = computed(() => rowsFor('plugins').filter((row) => row.kind === 'plugin'))
const sum = (key: string) => plugins.value.reduce((total, row) => total + row.values[key], 0)
const top = computed(() => [...plugins.value].sort((a, b) => b.values.time - a.values.time)[0])
const total = computed(() => sum('time'))
const totalBefore = computed(() => sum('before'))
const mostChanged = computed(() => [...plugins.value].sort((a, b) => Math.abs(b.values[CHANGE]) - Math.abs(a.values[CHANGE]))[0])
const hungriest = computed(() => [...plugins.value].sort((a, b) => b.values.memory - a.values.memory)[0])
const gc = computed(() => props.recording.gc)
const share = (time: number) => formatPercent(time / 1_000_000)

const start = computed(() => (hasTimes.value || view.value === 'types' ? COLUMNS[view.value][0].key : 'calls'))

function show(next: View) {
  if (next !== 'methods') owner.value = null
  view.value = next
  search.value = ''
  sort.value = start.value
  isAscending.value = false
}

function openPlugin(row: Row) {
  show('methods')
  owner.value = row
}

watch(
  () => [props.recording, props.earlier],
  () => show('plugins'),
  { immediate: true }
)

function exportCsv() {
  const unit = perSecond.value ? '_per_second' : ''
  const totals = ['exceptions', 'instanceSize']
  const extra = props.earlier ? ['before', CHANGE] : []
  const main = COLUMNS[view.value][0].csv
  const header = [
    'name',
    ...(view.value === 'types' ? [] : ['kind']),
    ...COLUMNS[view.value].map((column) => column.csv + (totals.includes(column.key) ? '' : unit)),
    ...extra.map((key) => `${main}${unit}_${key}`),
  ]
  const keys = [...COLUMNS[view.value].map((column) => column.key), ...extra]
  const rows = [...shown.value]
    .sort((a, b) => b.values[keys[0]] - a.values[keys[0]])
    .map((row) => [view.value === 'plugins' ? row.title : row.full, ...(view.value === 'types' ? [] : [row.kind ?? '']), ...keys.map((key) => row.values[key])])
  downloadText(`${props.name.replace(/\.cprf$/i, '').replace(/[^\w.-]+/g, '-')}-${view.value}.csv`, toCsv(header, rows), 'text/csv')
}

defineExpose({ exportCsv })
</script>

<template>
  <div>
    <section class="verdict" aria-live="polite">
      <template v-if="recording.isDifference">
        <h2>The difference between two recordings</h2>
        <p>The game saved this file from a comparison. A plus means the first recording was higher, a minus means the second one was. Numbers cover the whole recordings.</p>
      </template>
      <template v-else-if="!recording.assemblies.length">
        <h2>No plugins in this recording</h2>
        <p>Carbon only records plugins you told it to track. Run <code>c.profiler.track plugin *</code>, reload them with <code>c.reload *</code> and record again.</p>
      </template>
      <template v-else-if="!hasTimes && !hasCalls">
        <h2>Nothing here was tracked</h2>
        <p>Carbon measures time and calls only for plugins you told it to track, so this recording just has memory. Run <code>c.profiler.track plugin *</code>, reload them with <code>c.reload *</code> and record again.</p>
      </template>
      <template v-else-if="!hasTimes">
        <h2>This recording has no times</h2>
        <p>It was made without timings, so it can’t say what is slow. You can still see calls and memory. Leave out all flags when you record to get everything.</p>
      </template>
      <template v-else-if="!top">
        <h2>Only modules and other code in this recording</h2>
        <p>No plugin was tracked. Below is what was.</p>
      </template>
      <template v-else-if="earlier && mostChanged">
        <h2>
          Plugins went from {{ formatTime(totalBefore) }} to <strong>{{ formatTime(total) }}</strong> of every second
        </h2>
        <p v-if="mostChanged.values.change">
          {{ mostChanged.title }} changed the most, from {{ formatTime(mostChanged.values.before) }} to {{ formatTime(mostChanged.values.time) }}.
          <template v-if="mostChanged !== top">{{ top.title }} costs the most now, with {{ formatTime(top.values.time) }}.</template>
        </p>
      </template>
      <template v-else>
        <h2>
          <span class="who">{{ top.title }}</span> costs you the most: <strong>{{ formatTime(top.values.time) }}</strong> of every second
        </h2>
        <p v-if="plugins.length > 1">
          That is {{ formatPercent(top.values.time / total) }} of what the {{ plugins.length }} recorded plugins use. Together they take {{ formatTime(total) }} of every second, {{ share(total) }} of the server’s
          time. The rest is the game, Carbon, waiting for the next frame and plugins you didn’t record.
        </p>
        <p v-else>That is {{ share(total) }} of the server’s time. It’s the only plugin in this recording.</p>
        <p v-if="hungriest?.values.memory || gc.count > 0">
          <template v-if="hungriest?.values.memory">{{ hungriest.title }} asks for the most memory, {{ formatBytes(hungriest.values.memory) }} every second. </template>
          <template v-if="gc.count > 0"
            >Cleaning up memory paused the server {{ gc.count === 1 ? 'once' : `${gc.count} times` }}, for {{ formatTime(gc.time / gc.count) }}{{ gc.count === 1 ? '' : ' on average' }}.</template
          >
        </p>
      </template>
    </section>

    <div class="controls">
      <div class="segments" role="group" aria-label="What to list">
        <button type="button" :aria-pressed="view === 'plugins'" @click="show('plugins')">Plugins</button>
        <button type="button" :aria-pressed="view === 'methods'" @click="show('methods')">Methods</button>
        <button type="button" :aria-pressed="view === 'types'" @click="show('types')">Memory</button>
      </div>
      <label class="search">
        <Search :size="16" />
        <span class="sr-only">Search this list</span>
        <input v-model="search" class="field" type="search" placeholder="Search" autocomplete="off" spellcheck="false" />
      </label>
      <label class="sort">
        <span class="sr-only">Sort by</span>
        <select v-model="sort" class="field" @change="isAscending = sort === 'name'">
          <option v-for="column in columns" :key="column.key" :value="column.key">{{ column.label }}</option>
          <option v-if="earlier" :value="CHANGE">Change</option>
          <option value="name">Name</option>
        </select>
      </label>
      <label v-if="hasPlugins && view !== 'types' && !owner" class="only"><input v-model="isPluginsOnly" type="checkbox" /> Plugins only</label>
    </div>

    <div v-if="owner" class="inside">
      <h3>Methods in {{ owner.title }}</h3>
      <button type="button" class="button small" @click="owner = null"><X :size="15" /> Show all methods</button>
    </div>
    <p class="note">
      <template v-if="view === 'types'">Types of objects created while recording, by everything on the server. </template>
      <template v-if="perSecond">Per second, averaged over the recording.</template>
      <template v-if="perSecond && hasExceptions && view !== 'types'"> Exceptions are the total.</template>
    </p>

    <MetricTable
      v-if="shown.length"
      :key="view"
      v-model:sort="sort"
      v-model:ascending="isAscending"
      :start="start"
      :rows="shown"
      :columns="columns"
      :label="view === 'plugins' ? 'Plugins' : view === 'methods' ? 'Methods' : 'Types in memory'"
      :name-label="view === 'plugins' ? 'Name' : view === 'methods' ? 'Method' : 'Type'"
      :is-signed="recording.isDifference"
      :can-open="view === 'plugins'"
      :has-change="!!earlier"
      @open="openPlugin"
    />
    <p v-else class="empty">
      <template v-if="search">Nothing here is called “{{ search }}”. <button type="button" class="button small" @click="search = ''">Clear the search</button></template>
      <template v-else-if="view === 'types'">This recording has no memory types. Record without flags, or with <code>-am</code>, to get them.</template>
      <template v-else-if="view === 'methods'">This recording has no methods.</template>
      <template v-else>Nothing was tracked while this was recorded.</template>
    </p>
  </div>
</template>

<style scoped>
.verdict {
  max-width: 50rem;
  padding: 28px 0 32px;
}

.verdict h2 {
  margin: 0;
  font-size: clamp(23px, 3vw, 32px);
  font-stretch: 112%;
  overflow-wrap: anywhere;
}

.verdict h2 strong {
  color: var(--ember);
  font-weight: inherit;
  white-space: nowrap;
}

.verdict p {
  margin-top: 12px;
  color: var(--muted);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}

.search {
  position: relative;
  flex: 1 1 200px;
  max-width: 340px;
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

.sort {
  display: none;
}

.only {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  color: var(--muted);
  font-size: 14.5px;
}

.only input {
  accent-color: var(--ember);
}

.inside {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  margin-top: 24px;
}

.inside h3 {
  margin: 0;
  overflow-wrap: anywhere;
}

.note {
  margin: 14px 0 10px;
  color: var(--faint);
  font-size: 13.5px;
}

.empty {
  padding: 32px 0;
  border-top: 1px solid var(--line-strong);
  color: var(--muted);
}

@media (max-width: 820px) {
  .sort {
    display: block;
  }

  .search {
    max-width: none;
  }
}
</style>
