<script setup lang="ts">
import { RotateCw } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { Plugin } from '../../server/calls'
import { number, plural, withoutExtension } from '../format'
import { usePanel, usePoll } from '../panel'
import { usePluginActions } from '../plugin-actions'
import Notice from '../ui/Notice.vue'
import PluginPanel from './PluginPanel.vue'

const { session, can, detail, pick } = usePanel()
const { busy, load, unload, reload } = usePluginActions(session, () => can('console_input'))

const search = ref('')
const canEdit = computed(() => can('plugins_edit'))
const plugins = computed(() => session.data.plugins)

// Older versions of Carbon don't announce failed ones, so the list is asked for now and then.
usePoll(() => (busy.size ? undefined : session.refreshPlugins()), 15_000)

const fits = (...texts: string[]) => {
  const needle = search.value.trim().toLowerCase()
  return !needle || texts.some((x) => x.toLowerCase().includes(needle))
}
const loaded = computed(() => (plugins.value?.loaded ?? []).filter((x) => fits(x.name, x.file, x.author, x.description)).sort((a, b) => a.name.localeCompare(b.name)))
const failed = computed(() => (plugins.value?.failed ?? []).filter((x) => fits(x.file)))
const unloaded = computed(() => (plugins.value?.unloaded ?? []).filter((x) => fits(x) && !plugins.value!.loaded.some((y) => withoutExtension(y.file) === x)).sort())
const picked = computed(() => plugins.value?.loaded.find((x) => x.name === detail.value) ?? null)
const isBusy = (plugin: Plugin) => busy.has(withoutExtension(plugin.file))
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <input v-model="search" type="search" class="field" placeholder="Find a plugin" aria-label="Find a plugin" />
      <span v-if="plugins" class="small-text extra-words">{{ plural(plugins.loaded.length, 'plugin') }} loaded</span>
      <button type="button" class="button small quiet end" aria-label="Refresh" @click="session.refreshPlugins()"><RotateCw :size="15" /><span class="extra-words">Refresh</span></button>
    </div>

    <Notice v-if="!plugins" title="Loading plugins" is-loading />
    <Notice v-else-if="loaded.length + failed.length + unloaded.length === 0" :title="search.trim() ? 'No plugin matches' : 'No plugins yet'" :text="search.trim() ? undefined : 'Put a .cs file into carbon/plugins on the server and it shows up here.'" />
    <div v-else class="scroll">
      <section v-if="failed.length" aria-labelledby="failed">
        <h3 id="failed" class="group-title">Didn’t compile <span class="muted numbers">{{ number(failed.length) }}</span></h3>
        <div v-for="plugin in failed" :key="plugin.file" class="plugin">
          <div class="what">
            <b>{{ plugin.file }}</b>
            <ul class="errors">
              <li v-for="(error, i) in plugin.errors" :key="i">
                <span class="where mono">line {{ error.line }}, column {{ error.column }}</span> {{ error.message }} <span class="mono muted">{{ error.code }}</span>
              </li>
            </ul>
          </div>
          <div v-if="canEdit" class="actions">
            <button type="button" class="button small" :disabled="busy.has(plugin.file)" @click="load(plugin.file)">{{ busy.has(plugin.file) ? 'Compiling' : 'Try again' }}</button>
          </div>
        </div>
      </section>

      <section v-if="loaded.length" aria-labelledby="loaded">
        <h3 id="loaded" class="group-title">Loaded <span class="muted numbers">{{ number(loaded.length) }}</span></h3>
        <div v-for="plugin in loaded" :key="plugin.file" class="plugin" :class="{ picked: plugin.name === detail }">
          <button type="button" class="what" :aria-pressed="plugin.name === detail" @click="pick(plugin.name === detail ? '' : plugin.name)">
            <b>{{ plugin.name }}</b> <span class="small-text numbers">{{ plugin.version }}<template v-if="plugin.author">, by {{ plugin.author }}</template></span>
            <span v-if="plugin.description" class="description">{{ plugin.description }}</span>
          </button>
          <div v-if="canEdit" class="actions">
            <button type="button" class="button small" :disabled="isBusy(plugin)" :aria-label="`Reload ${plugin.name}`" @click="reload(plugin)">{{ isBusy(plugin) ? 'Working' : 'Reload' }}</button>
            <button type="button" class="button small quiet" :disabled="isBusy(plugin)" :aria-label="`Unload ${plugin.name}`" @click="unload(plugin)">Unload</button>
          </div>
        </div>
      </section>

      <section v-if="unloaded.length" aria-labelledby="unloaded">
        <h3 id="unloaded" class="group-title">Not loaded <span class="muted numbers">{{ number(unloaded.length) }}</span></h3>
        <div v-for="file in unloaded" :key="file" class="plugin">
          <div class="what"><b>{{ file }}</b></div>
          <div v-if="canEdit" class="actions">
            <button type="button" class="button small" :disabled="busy.has(file)" :aria-label="`Load ${file}`" @click="load(file)">{{ busy.has(file) ? 'Compiling' : 'Load' }}</button>
          </div>
        </div>
      </section>
      <p v-if="!canEdit" class="block small-text">Your account can look at plugins, not change them.</p>
    </div>

    <PluginPanel v-if="picked" :key="picked.file" :plugin="picked" @close="pick('')" />
  </div>
</template>

<style scoped>
.group-title {
  margin: 0;
  padding: 18px 20px 8px;
}

.plugin {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-right: 20px;
  border-bottom: 1px solid var(--line);
}

button.what:hover b {
  color: var(--ember-hover);
}

.picked {
  background: var(--raised);
  box-shadow: inset 2px 0 var(--ember);
}

.what {
  flex: 1;
  min-width: 0;
  padding: 11px 0 11px 20px;
  text-align: left;
}

button.what:focus-visible {
  outline-offset: -2px;
}

b {
  margin-right: 4px;
  font-weight: 580;
}

.description {
  display: block;
  color: var(--muted);
  font-size: 14px;
}

.actions {
  display: flex;
  flex: none;
  gap: 4px;
}

.errors {
  display: grid;
  gap: 4px;
  margin-top: 6px;
  padding: 0;
  list-style: none;
  font-size: 14px;
  overflow-wrap: anywhere;
}

.where {
  margin-right: 6px;
  color: var(--bad);
}

@media (max-width: 700px) {
  .group-title {
    padding-inline: 14px;
  }

  .plugin {
    align-items: flex-start;
    flex-direction: column;
    gap: 0;
    padding: 0 14px 10px;
  }

  .what {
    padding: 11px 0 8px;
  }
}
</style>
