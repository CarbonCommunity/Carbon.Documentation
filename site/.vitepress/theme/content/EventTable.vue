<script setup lang="ts">
/** Every CarbonEvent, grouped by when it happens. Names come from data/events.json, the rest from reading the source. */
import events from '@data/events.json'
import { computed, ref } from 'vue'

interface About {
  when: string
  payload?: string
  /** Set when the event exists in the enum but nothing fires it. */
  never?: boolean
  source?: string
}

const repo = 'https://github.com/CarbonCommunity/Carbon/blob/main/src/'
const carbon = 'Carbon.Components/Carbon.Common/src/Carbon/'
const community = 'Carbon.Components/Carbon.Common/src/Community.'
const bootstrap = 'Carbon.Components/Carbon.Bootstrap/src/Patches/'

const extension = 'Path of the DLL'
const module = 'Path of the DLL. ModuleEventArgs adds ModulePackage and Data'

const phases: { title: string; events: Record<string, About> }[] = [
  {
    title: 'While the server starts',
    events: {
      StartupShared: { when: 'Rust begins its shared startup. Packages and Carbon.dll load now.', source: bootstrap + 'Bootstrap.cs#L12' },
      ComponentLoaded: { when: 'A package or Carbon.dll has loaded.', payload: 'Path of the DLL', source: carbon + 'Managers/Addons/ComponentManager.cs#L80' },
      CarbonStartup: { when: 'Carbon’s config is loaded, nothing else is.', source: community + 'Lifecycle.cs#L53' },
      LibrariesInstalled: { when: 'Carbon’s libraries are set up. The Oxide package makes permissions and data files ready here.', source: community + 'Libraries.cs#L18' },
      CarbonStartupComplete: { when: 'Community.Runtime is ready. The core plugin, modules and plugins are not loaded yet.', source: community + 'Lifecycle.cs#L98' },
      StartupSharedComplete: { when: 'Rust’s shared startup is done.', source: bootstrap + 'Bootstrap.cs#L17' },
      FileSystemWarmup: { when: 'Rust starts loading its assets.', source: bootstrap + 'FileSystem_Warmup.cs#L16' },
      FileSystemWarmupComplete: { when: 'Right after FileSystemWarmup. The loading itself goes on in the background.', source: bootstrap + 'FileSystem_Warmup.cs#L22' },
      HooksPatchedFullFrame: { when: 'The first round of hooks is patched, all in one frame.', source: carbon + 'Hooking/PatchManager.cs#L417' },
      HooksInstalled: { when: 'All hook files are read. The core plugin and the modules load now.', source: carbon + 'Hooking/PatchManager.cs#L237' },
      HookValidatorRefreshed: { when: 'The core plugin and modules are up. server.cfg runs, then plugins start compiling.', source: community + 'Lifecycle.cs#L70' },
    },
  },
  {
    title: 'Extensions and modules',
    events: {
      ExtensionLoaded: { when: 'An extension has loaded.', payload: extension, source: carbon + 'Managers/Addons/ExtensionManager.cs#L423' },
      ExtensionLoadFailed: { when: 'An extension threw while loading.', payload: extension, source: carbon + 'Managers/Addons/ExtensionManager.cs#L435' },
      ModuleLoaded: { when: 'A module DLL has loaded.', payload: module, source: carbon + 'Managers/Addons/ModuleAssemblyManager.cs#L228' },
      ModuleLoadFailed: { when: 'A module DLL threw while loading.', payload: module, source: carbon + 'Managers/Addons/ModuleAssemblyManager.cs#L237' },
    },
  },
  {
    title: 'Plugins',
    events: {
      PluginLoaded: { when: 'A plugin has loaded: Init and Loaded have run.', payload: 'The Plugin', source: carbon + 'Modding/ModLoader.cs#L345' },
      PluginPreload: { when: 'Straight after PluginLoaded, despite its name.', payload: 'The Plugin', source: carbon + 'Scripting/ScriptLoader.cs#L474' },
      PluginLoadFailed: { when: 'A plugin didn’t compile or didn’t start. Fires every time, also when the errors are the same as before.', payload: 'The CompilationResult, with the file and its errors', source: carbon + 'Modding/ModLoader.cs#L56' },
      PluginUnloaded: { when: 'A plugin’s Unload has run and it is being taken out.', payload: 'The Plugin', source: carbon + 'Modding/ModLoader.cs#L387' },
      AllPluginsLoaded: { when: 'Nothing is left to compile. Fires again after every later batch or saved file.', source: carbon + 'Modding/ModLoader.cs#L751' },
      AllPluginsInitialized: { when: 'Every plugin has had OnServerInitialized. Also fires again after later batches.', source: carbon + 'Modding/ModLoader.cs#L798' },
    },
  },
  {
    title: 'While the server runs and stops',
    events: {
      OnServerInitialized: { when: 'The map is loaded and the server accepts connections.', source: 'Carbon.Hooks/Carbon.Hooks.Base/src/Static/IOnServerInitialized.cs#L26' },
      OnServerSave: { when: 'The server saves the world. Not on Carbon Vanilla.', source: carbon + 'CorePlugin/Core.Plugin.cs#L137' },
      CarbonShutdown: { when: 'Carbon starts to unload itself.', source: community + 'Lifecycle.cs#L107' },
      CarbonShutdownComplete: { when: 'Carbon is unloaded.', source: community + 'Lifecycle.cs#L129' },
      CarbonShutdownFailed: { when: 'Something threw while Carbon unloaded.', source: community + 'Lifecycle.cs#L134' },
    },
  },
  {
    title: 'In the enum, but never fired',
    events: {
      ExtensionUnloaded: { when: 'Only if other code unloads an extension. Carbon itself doesn’t.', never: true, source: carbon + 'Managers/Addons/ExtensionManager.cs#L458' },
      ExtensionUnloadFailed: { when: 'The same.', never: true, source: carbon + 'Managers/Addons/ExtensionManager.cs#L466' },
      ModuleUnloaded: { when: 'Only if other code unloads a module DLL. Carbon itself doesn’t.', never: true, source: carbon + 'Managers/Addons/ModuleAssemblyManager.cs#L266' },
      ModuleUnloadFailed: { when: 'The same.', never: true, source: carbon + 'Managers/Addons/ModuleAssemblyManager.cs#L277' },
      HookFetchStart: { when: 'Sits in a method that nothing calls.', never: true, source: carbon + 'Hooking/PatchManager.cs#L274' },
      HookFetchEnd: { when: 'Sits in a method that nothing calls.', never: true, source: carbon + 'Hooking/PatchManager.cs#L327' },
      ComponentUnloaded: { when: 'No code fires it.', never: true },
      ComponentLoadFailed: { when: 'No code fires it.', never: true },
      ComponentUnloadFailed: { when: 'No code fires it.', never: true },
      HarmonyLoaded: { when: 'No code fires it.', never: true },
      HarmonyLoadFailed: { when: 'No code fires it.', never: true },
    },
  },
]

const names = new Set(events.map((e) => e.name))
const known = new Set(phases.flatMap((p) => Object.keys(p.events)))

// Follows the enum: a removed event disappears, a new one shows up at the end until someone describes it.
const all = phases.map((p) => ({ title: p.title, events: Object.entries(p.events).filter(([name]) => names.has(name)) }))
const added = events.filter((e) => !known.has(e.name)).map((e): [string, About] => [e.name, { when: 'New. Not described here yet.' }])
if (added.length) all.push({ title: 'New events', events: added })

const query = ref('')
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return all
    .map((p) => ({ ...p, events: p.events.filter(([name, e]) => words.every((w) => `${name} ${e.when} ${e.payload ?? ''}`.toLowerCase().includes(w))) }))
    .filter((p) => p.events.length)
})
</script>

<template>
  <div class="events">
    <input v-model="query" class="field" type="search" placeholder="Filter, for example plugin" aria-label="Filter events" />
    <section v-for="phase in shown" :key="phase.title">
      <h4>{{ phase.title }}</h4>
      <ul>
        <li v-for="[name, event] in phase.events" :key="name" :class="{ never: event.never }">
          <code>{{ name }}</code>
          <div>
            {{ event.when }}
            <small v-if="event.payload">Payload: {{ event.payload }}</small>
          </div>
          <a v-if="event.source" class="plain" :href="repo + event.source" target="_blank" rel="noreferrer" :aria-label="`Source of ${name}`">Source</a>
        </li>
      </ul>
    </section>
    <p v-if="!shown.length">No event matches “{{ query }}”.</p>
  </div>
</template>

<style scoped>
.events {
  margin: 24px 0;
}

.field {
  max-width: 340px;
}

.events h4 {
  margin: 26px 0 8px;
  font-size: 15px;
  font-weight: 620;
}

.events ul {
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--line);
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 220px 1fr auto;
  gap: 4px 18px;
  margin: 0 !important;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
  font-size: 15px;
  line-height: 1.5;
}

li code {
  justify-self: start;
  align-self: start;
  font-size: 13.5px;
  overflow-wrap: anywhere;
}

.never > * {
  color: var(--faint);
}

small {
  display: block;
  color: var(--muted);
  font-size: 13.5px;
}

a {
  color: var(--muted);
  font-size: 13.5px;
}

a:hover {
  color: var(--ember);
}

@media (max-width: 700px) {
  li {
    grid-template-columns: 1fr auto;
  }

  li div {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
