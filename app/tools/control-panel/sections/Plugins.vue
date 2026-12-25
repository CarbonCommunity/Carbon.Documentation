<script setup lang="ts">
import { FileCode, RotateCw } from '@lucide/vue'
import { computed, ref, shallowReactive } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import { pluginDetails, type Plugin, type PluginDetails } from '../../server/calls'
import { bytes, duration, number, plural, withoutExtension } from '../format'
import { usePanel, usePoll } from '../panel'
import { usePluginActions } from '../plugin-actions'
import { usePluginFiles } from '../plugin-files'
import Notice from '../ui/Notice.vue'
import PluginPanel from './PluginPanel.vue'

const panel = usePanel()
const { session, can, detail, pick } = panel
const { busy, load, unload, reload } = usePluginActions(session, () => can('console_input'))
const { canOpen, openSource } = usePluginFiles(panel)

/** All of them are marked in the file. */
const MAX_ERRORS = 5
/** Of the time the server has. Above this a plugin is worth a look. */
const MUCH_TIME = 0.05

const search = ref('')
const canEdit = computed(() => can('plugins_edit'))
const plugins = computed(() => session.data.plugins)

// Older versions of Carbon don't announce failed ones, so the list is asked for now and then.
usePoll(() => (busy.size ? undefined : session.refreshPlugins()), 15_000)

// ---------- What each one takes ----------

interface Cost {
  uptime: number
  /** Part of the server's time that went into its hooks, from 0 to 1. */
  share: number
  time: number
  calls: number
  memory: number
  spikes: number
}

const costs = shallowReactive(new Map<string, Cost>())
/** The server doesn't answer about some, and every one of those would hold up the others. */
const silent = new Set<string>()
const keyOf = (plugin: Plugin) => `${plugin.file} ${plugin.version}`

function costOf({ uptime, memory, hooks }: PluginDetails): Cost {
  const sum = (key: 'time' | 'fires' | 'lagSpikes') => hooks.reduce((total, x) => total + x[key], 0)
  const time = sum('time')
  return { uptime, share: uptime > 0 ? time / (uptime * 1000) : 0, time, calls: sum('fires'), memory, spikes: sum('lagSpikes') }
}

usePoll(async () => {
  for (const plugin of plugins.value?.loaded ?? []) {
    const key = keyOf(plugin)
    if (silent.has(key) || session.link.state.value.status !== 'online') continue
    try {
      costs.set(key, costOf(await pluginDetails(session.link, plugin.name)))
    } catch {
      if (session.link.state.value.status === 'online' && plugins.value?.loaded.some((x) => keyOf(x) === key)) silent.add(key)
    }
  }
}, () => (plugins.value ? 10_000 : 500))

const percent = (share: number) => (share > 0 && share < 0.0001 ? '< 0.01%' : `${(share * 100).toFixed(share < 0.1 ? 2 : 1)}%`)

// ---------- The list ----------

const fits = (...texts: string[]) => {
  const needle = search.value.trim().toLowerCase()
  return !needle || texts.some((x) => x.toLowerCase().includes(needle))
}
const sort = useSort<{ plugin: Plugin; cost?: Cost }, 'name' | 'time' | 'calls' | 'memory' | 'uptime'>(
  {
    name: { label: 'Name', value: (x) => x.plugin.name },
    time: { label: 'Server time', value: (x) => x.cost?.share, isDown: true, hint: 'Part of the server’s time that went into its hooks since it was loaded' },
    calls: { label: 'Calls', value: (x) => x.cost?.calls, isDown: true, hint: 'How often its hooks were called since it was loaded' },
    memory: { label: 'Memory', value: (x) => x.cost && (x.cost.memory >= 0 ? x.cost.memory : Infinity), isDown: true, hint: 'Made since it was loaded' },
    uptime: { label: 'Loaded for', value: (x) => x.cost?.uptime },
  },
  'name',
  (a, b) => a.plugin.name.localeCompare(b.plugin.name)
)
const loaded = computed(() => sort.apply((plugins.value?.loaded ?? []).filter((x) => fits(x.name, x.file, x.author, x.description)).map((plugin) => ({ plugin, cost: costs.get(keyOf(plugin)) }))))
const failed = computed(() => (plugins.value?.failed ?? []).filter((x) => fits(x.file)))
const isLoaded = (file: string) => plugins.value!.loaded.some((x) => withoutExtension(x.file) === file)
const unloaded = computed(() => (plugins.value?.unloaded ?? []).filter((x) => fits(x) && !isLoaded(x)).sort())
const picked = computed(() => plugins.value?.loaded.find((x) => x.name === detail.value) ?? null)
const isBusy = (plugin: Plugin) => busy.has(withoutExtension(plugin.file))

const opening = ref('')
async function openFile(file: string, at?: { line: number; column: number }) {
  if (opening.value) return
  opening.value = file
  await openSource(file, at)
  opening.value = ''
}
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <input v-model="search" type="search" class="field" placeholder="Find a plugin" aria-label="Find a plugin" />
      <span v-if="plugins" class="small-text extra-words">{{ plural(plugins.loaded.length, 'plugin') }} loaded</span>
      <button type="button" class="button small quiet end" aria-label="Refresh" @click="session.refreshPlugins()"><RotateCw :size="14" /><span class="extra-words">Refresh</span></button>
    </div>

    <Notice v-if="!plugins" title="Loading plugins" is-loading />
    <Notice v-else-if="loaded.length + failed.length + unloaded.length === 0" :title="search.trim() ? 'No plugin matches' : 'No plugins yet'" :text="search.trim() ? undefined : 'Put a .cs file into carbon/plugins on the server and it shows up here.'" />
    <div v-else class="scroll">
      <section v-if="failed.length" aria-labelledby="failed">
        <h3 id="failed" class="group-title">Didn’t compile <span class="muted numbers">{{ number(failed.length) }}</span></h3>
        <div v-for="plugin in failed" :key="plugin.file" class="failed">
          <div class="failed-head">
            <b>{{ plugin.file }}</b>
            <span class="bad">{{ plural(plugin.errors.length, 'error') }}</span>
            <span v-if="isLoaded(plugin.file)" class="small-text">An earlier version is still running</span>
            <div class="actions">
              <button v-if="canOpen()" type="button" class="button small" :disabled="opening === plugin.file" @click="openFile(plugin.file, plugin.errors[0])"><FileCode :size="14" />Open file</button>
              <button v-if="canEdit" type="button" class="button small" :disabled="busy.has(plugin.file)" @click="load(plugin.file)">{{ busy.has(plugin.file) ? 'Compiling' : 'Try again' }}</button>
            </div>
          </div>
          <ul>
            <li v-for="(error, i) in plugin.errors.slice(0, MAX_ERRORS)" :key="i">
              <component :is="canOpen() ? 'button' : 'div'" :type="canOpen() ? 'button' : undefined" class="error" :title="canOpen() ? 'Open the file at this line' : undefined" @click="canOpen() && openFile(plugin.file, error)">
                <span class="where mono">{{ error.line }}:{{ error.column }}</span>
                <span class="message">{{ error.message }} <span class="mono muted">{{ error.code }}</span></span>
              </component>
            </li>
          </ul>
          <p v-if="plugin.errors.length > MAX_ERRORS" class="small-text more">And {{ number(plugin.errors.length - MAX_ERRORS) }} more{{ canOpen() ? ', all marked in the file' : '' }}.</p>
        </div>
      </section>

      <section v-if="loaded.length" aria-labelledby="loaded">
        <div class="plugin head">
          <h3 id="loaded" class="group-title">Loaded <span class="muted numbers">{{ number(loaded.length) }}</span></h3>
          <div class="orders small-text" role="group" aria-label="Order by">
            <SortHead class="by-name" :sort="sort" by="name" is-plain />
            <SortHead v-for="key in ['time', 'calls', 'memory', 'uptime']" :key="key" :sort="sort" :by="key" is-plain is-right />
          </div>
        </div>
        <div v-for="{ plugin, cost } in loaded" :key="plugin.file" class="plugin" :class="{ picked: plugin.name === detail }">
          <button type="button" class="what" :aria-pressed="plugin.name === detail" @click="pick(plugin.name === detail ? '' : plugin.name)">
            <span class="title"
              ><b>{{ plugin.name }}</b> <span class="small-text numbers">{{ plugin.version }}<template v-if="plugin.author">, by {{ plugin.author }}</template></span>
              <span v-if="cost?.spikes" class="tag warn" title="Hooks that took unusually long">{{ plural(cost.spikes, 'lag spike') }}</span></span
            >
            <span v-if="plugin.description" class="small-text ellipsis description" :title="plugin.description">{{ plugin.description }}</span>
          </button>
          <div class="costs numbers">
            <template v-if="cost">
              <span :class="{ much: cost.share > MUCH_TIME }" :title="`${number(cost.time)} ms in its hooks since it was loaded`">{{ percent(cost.share) }}<i> server time</i></span>
              <span>{{ number(cost.calls) }}<i> calls</i></span>
              <span>{{ cost.memory >= 0 ? bytes(cost.memory) : 'Over 2 GB' }}</span>
              <span><i>for </i>{{ duration(cost.uptime) }}</span>
            </template>
          </div>
          <div class="actions">
            <button v-if="canOpen()" type="button" class="button small quiet icon" title="Open its file" :aria-label="`Open the file of ${plugin.name}`" :disabled="opening === withoutExtension(plugin.file)" @click="openFile(withoutExtension(plugin.file))"><FileCode :size="15" /></button>
            <template v-if="canEdit">
              <button type="button" class="button small" :disabled="isBusy(plugin)" :aria-label="`Reload ${plugin.name}`" @click="reload(plugin)">{{ isBusy(plugin) ? 'Working' : 'Reload' }}</button>
              <button type="button" class="button small quiet" :disabled="isBusy(plugin)" :aria-label="`Unload ${plugin.name}`" @click="unload(plugin)">Unload</button>
            </template>
          </div>
        </div>
      </section>

      <section v-if="unloaded.length" aria-labelledby="unloaded">
        <h3 id="unloaded" class="group-title">Not loaded <span class="muted numbers">{{ number(unloaded.length) }}</span></h3>
        <div v-for="file in unloaded" :key="file" class="plugin">
          <div class="what"><b>{{ file }}</b></div>
          <div class="actions">
            <button v-if="canOpen()" type="button" class="button small quiet icon" title="Open its file" :aria-label="`Open the file of ${file}`" :disabled="opening === file" @click="openFile(file)"><FileCode :size="15" /></button>
            <button v-if="canEdit" type="button" class="button small" :disabled="busy.has(file)" :aria-label="`Load ${file}`" @click="load(file)">{{ busy.has(file) ? 'Compiling' : 'Load' }}</button>
          </div>
        </div>
      </section>
      <p v-if="!canEdit" class="block small-text">Your account can look at plugins, not change them.</p>
    </div>

    <PluginPanel v-if="picked" :key="picked.file" :plugin="picked" @close="pick('')" />
  </div>
</template>

<style scoped>
.scroll {
  container-type: inline-size;
}

.group-title {
  margin: 0;
  padding: 12px 12px 6px;
}

b {
  font-weight: 580;
}

/* ---------- Didn't compile ---------- */

.failed {
  padding: 5px 0 7px;
  border-bottom: 1px solid var(--line);
  background: rgb(239 107 98 / 0.05);
  box-shadow: inset 2px 0 var(--bad);
}

.failed-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  padding: 0 12px;
}

.failed-head .actions {
  margin-left: auto;
}

.bad {
  color: var(--bad);
}

.failed ul {
  margin-top: 3px;
  padding: 0;
  list-style: none;
}

.error {
  display: flex;
  gap: 10px;
  width: 100%;
  padding: 3px 12px;
  text-align: left;
}

button.error:hover {
  background: rgb(239 107 98 / 0.12);
}

button.error:focus-visible {
  outline-offset: -2px;
}

.where {
  flex: none;
  min-width: 52px;
  color: var(--bad);
}

.message {
  min-width: 0;
  overflow-wrap: anywhere;
}

.more {
  padding: 2px 12px 0 74px;
}

/* ---------- The others ---------- */

.plugin {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-right: 12px;
  border-bottom: 1px solid var(--line);
}

.plugin:not(.head, .picked):hover {
  background: var(--surface);
}

.picked {
  background: var(--raised);
  box-shadow: inset 2px 0 var(--ember);
}

.what {
  flex: 1;
  min-width: 0;
}

.what {
  padding: 6px 0 6px 12px;
  text-align: left;
}

button.what:hover b {
  color: var(--ember-hover);
}

button.what:focus-visible {
  outline-offset: -2px;
}

.title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 6px;
}

.description {
  display: block;
}

.costs {
  display: grid;
  flex: none;
  grid-template-columns: 82px 76px 64px 76px;
  gap: 10px;
  text-align: right;
}

.orders {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr) 82px 76px 64px 76px;
  gap: 10px;
}

.orders :deep(button) {
  min-height: 26px;
}

.costs i {
  display: none;
  font-style: normal;
}

.much {
  color: var(--warn);
}

.actions {
  display: flex;
  flex: none;
  justify-content: flex-end;
  gap: 4px;
}

.plugin > .actions {
  min-width: 164px;
}

/* As wide as the buttons below it. */
.head::after {
  flex: none;
  width: 164px;
  content: '';
}

.icon {
  padding-inline: 6px;
}

/* No room for columns, so the numbers go below the name and say what they are. */
@container (max-width: 760px) {
  .plugin:not(.head) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0 10px;
  }

  .head::after {
    display: none;
  }

  .orders {
    display: flex;
    flex-wrap: wrap;
    gap: 0 14px;
  }

  .what {
    padding-block: 7px;
  }

  .costs {
    display: flex;
    flex-wrap: wrap;
    grid-row: 2;
    grid-column: 1 / -1;
    gap: 0 14px;
    padding: 0 0 7px 12px;
    color: var(--muted);
    font-size: 12.5px;
  }

  .costs:empty {
    display: none;
  }

  .costs i {
    display: inline;
  }

  .much {
    color: var(--warn);
  }

  .plugin > .actions {
    min-width: 0;
  }

  .more {
    padding-left: 12px;
  }
}
</style>
