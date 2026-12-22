<script setup lang="ts">
/** The chain from the game process to a running plugin. Pick a stage to see its project, its source and what it prints. */
import { ref } from 'vue'

interface Stage {
  name: string
  short: string
  project: string
  source: string
  does: string[]
  prints?: string
  stuck: string
}

const repo = 'https://github.com/CarbonCommunity/Carbon/blob/main/'
const components = 'src/Carbon.Components/'

const stages: Stage[] = [
  {
    name: 'Doorstop',
    short: 'Gets into the process',
    project: 'Unity Doorstop, a third-party native library',
    source: 'tools/helpers/doorstop_config.ini#L4',
    does: [
      'On Windows the server loads winhttp.dll from its own folder. On Linux carbon.sh puts libdoorstop.so in front of everything else.',
      'It starts Carbon.Preloader.dll before Unity runs any of the game.',
    ],
    stuck: 'Nothing from Carbon in the console at all: winhttp.dll is missing, or the Linux server was started without carbon.sh.',
  },
  {
    name: 'Preloader',
    short: 'Updates Carbon',
    project: 'Carbon.Preloader',
    source: components + 'Carbon.Preloader/src/Entrypoint.cs#L13',
    does: [
      'Reads carbon/config.json and, when self-updating is on, replaces the files in carbon/managed and carbon/native.',
      'Then loads Carbon.Startup.dll, which may be the one it just downloaded.',
    ],
    prints: " Skipped self-updating process as it's disabled in the config.",
    stuck: 'An update can only happen here, because nothing it replaces is loaded yet.',
  },
  {
    name: 'Startup',
    short: 'Patches Rust in memory',
    project: 'Carbon.Startup and Carbon.Publicizer.Shared',
    source: components + 'Carbon.Startup/src/Entrypoint.cs#L83',
    does: [
      'Makes the private members of Assembly-CSharp and other Rust assemblies public, in memory.',
      'Adds one call to Rust’s own startup method. That call is how Carbon gets back in later.',
      'Moves and copies files that older versions kept elsewhere.',
    ],
    prints: ' Initialized Carbon.Startup 3.0.0.0',
    stuck: 'Rust’s files on disk are never changed by this step.',
  },
  {
    name: 'Bootstrap',
    short: 'Creates the services',
    project: 'Carbon.Bootstrap',
    source: components + 'Carbon.Bootstrap/src/Bootstrap.cs#L35',
    does: [
      'Runs when the game reaches Bootstrap.Init_Tier0.',
      'Creates the services that outlive a Carbon reload: events, commands, file watching, downloads.',
      'Holds back Rust’s asset loading until plugins have compiled.',
    ],
    prints: 'Carbon.Bootstrap loaded.',
    stuck: 'Harmony’s own log starts here: carbon/logs/Carbon.Harmony.log.',
  },
  {
    name: 'Packages',
    short: 'Adds Oxide support',
    project: 'Carbon.Oxide',
    source: components + 'Carbon.Oxide/src/Package/OxidePackage.cs#L112',
    does: [
      'Loads every DLL in carbon/managed/packages.',
      'Carbon.Oxide.dll is one. It teaches the compiler about Oxide plugins, adds permissions, and registers the Oxide hooks.',
      'Carbon Vanilla ships without that file.',
    ],
    stuck: 'Packages come before Carbon.dll so that everything they register is known before the first plugin compiles.',
  },
  {
    name: 'Community',
    short: 'Starts the framework',
    project: 'Carbon and Carbon.Common',
    source: components + 'Carbon.Common/src/Community.Lifecycle.cs#L18',
    does: [
      'Carbon.dll creates one Community object. Everything in Carbon hangs off Community.Runtime.',
      'Loads the config, the vault, the scheduler, the hook manager, the plugin sources and the module registry.',
    ],
    prints: 'Carbon 3.0.0.0 [2027.01.07.0] ... on Windows',
    stuck: 'The Carbon and Rust versions are printed here. They are the two lines to paste when asking for help.',
  },
  {
    name: 'Hooks',
    short: 'Reads the hook DLLs',
    project: 'Carbon.Hooks.Base, .Community and .Oxide',
    source: components + 'Carbon.Common/src/Carbon/Hooking/PatchManager.cs#L145',
    does: [
      'Downloads newer hook files if hook updates are on, then reads them from carbon/managed/hooks.',
      'Patches the hooks Carbon itself needs. The rest wait for a plugin that uses them.',
      'Then the core plugin with the c. commands loads, and the modules.',
    ],
    prints: "- Loaded N hooks (N/N/N) from file 'Carbon.Hooks.Base.dll' in Nms",
    stuck: 'Printed only with Logging.ReducedLogging off. The three numbers are always patched, needed by Carbon, and patched on demand.',
  },
  {
    name: 'Plugins',
    short: 'Compiles your code',
    project: 'Carbon.Common, folder Carbon/Scripting',
    source: components + 'Carbon.Common/src/Carbon/Scripting/PluginSources.cs#L117',
    does: [
      'Finds the .cs and .cszip files and compiles them, one after another while the server is still starting.',
      'Runs Init and Loaded on each plugin.',
    ],
    prints: 'Loaded plugin MyPlugin v1.0.0 by You [198ms]',
    stuck: 'A plugin that doesn’t compile is reported and skipped. The server goes on.',
  },
  {
    name: 'Server ready',
    short: 'Calls OnServerInitialized',
    project: 'Carbon.Hooks.Base',
    source: 'src/Carbon.Hooks/Carbon.Hooks.Base/src/Static/IOnServerInitialized.cs#L21',
    does: [
      'The map loads. When Rust opens the server for connections, Carbon calls OnServerInitialized on every plugin.',
      'From now on plugins compile on a background thread, so saving a file doesn’t freeze the game.',
    ],
    prints: ' Batch completed! OSI on N plugins.',
    stuck: 'OSI is short for OnServerInitialized. Entities and the map exist from here on, not earlier.',
  },
]

const selected = ref(0)
const list = ref<HTMLElement>()

function move(event: KeyboardEvent) {
  const steps: Record<string, number> = { ArrowDown: selected.value + 1, ArrowUp: selected.value - 1, Home: 0, End: stages.length - 1 }
  const to = steps[event.key]
  if (to === undefined) return
  event.preventDefault()
  selected.value = (to + stages.length) % stages.length
  list.value?.querySelectorAll<HTMLElement>('[role=tab]')[selected.value].focus()
}
</script>

<template>
  <div ref="list" class="boot" role="tablist" aria-orientation="vertical" aria-label="From the game process to your plugin" @keydown="move">
    <template v-for="(stage, i) in stages" :key="stage.name">
      <button
        :id="`boot-tab-${i}`"
        type="button"
        role="tab"
        :aria-selected="selected === i"
        :aria-controls="`boot-panel-${i}`"
        :tabindex="selected === i ? 0 : -1"
        :class="{ done: i < selected }"
        @click="selected = i"
      >
        <i aria-hidden="true">{{ i + 1 }}</i>
        <strong>{{ stage.name }}</strong>
        <span>{{ stage.short }}</span>
      </button>
      <section v-show="selected === i" :id="`boot-panel-${i}`" role="tabpanel" :aria-labelledby="`boot-tab-${i}`" :style="{ gridRowEnd: `span ${stages.length}` }">
        <p v-for="line in stage.does" :key="line">{{ line }}</p>
        <pre v-if="stage.prints">{{ stage.prints }}</pre>
        <p class="note">{{ stage.stuck }}</p>
        <footer>
          <span>{{ stage.project }}</span>
          <a class="button small plain" :href="repo + stage.source" target="_blank" rel="noreferrer">Read the source</a>
        </footer>
      </section>
    </template>
  </div>
</template>

<style scoped>
.boot {
  display: grid;
  grid-template-columns: minmax(230px, 5fr) 8fr;
  margin: 24px 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
  overflow: hidden;
}

button[role='tab'] {
  position: relative;
  display: grid;
  grid-template-columns: 24px 1fr;
  column-gap: 14px;
  grid-column: 1;
  padding: 10px 16px;
  text-align: left;
  cursor: pointer;
}

button[role='tab']:hover {
  background: var(--raised);
}

button[role='tab'][aria-selected='true'] {
  background: var(--ember-tint);
}

button[role='tab']:focus-visible {
  outline-offset: -2px;
}

/* The line that joins the numbers. */
button[role='tab']:not(:last-of-type)::after {
  position: absolute;
  top: 36px;
  bottom: -12px;
  left: 27px;
  z-index: 1;
  width: 2px;
  background: var(--line-strong);
  content: '';
}

button.done:not(:last-of-type)::after {
  background: var(--ember);
}

i {
  z-index: 2;
  grid-row: 1 / 3;
  width: 24px;
  height: 24px;
  margin-top: 2px;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  background: var(--bg);
  color: var(--muted);
  font: 600 12px/22px var(--font);
  text-align: center;
}

.done i,
[aria-selected='true'] i {
  border-color: var(--ember);
  color: var(--ember);
}

strong {
  font-size: 15px;
  font-weight: 620;
  line-height: 1.4;
}

button span {
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.4;
}

section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  grid-row-start: 1;
  grid-column: 2;
  min-width: 0;
  padding: 22px 24px;
  border-left: 1px solid var(--line);
}

section p {
  margin: 0;
  font-size: 15px;
  line-height: 1.6;
}

pre {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font: 13px/1.6 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

section .note {
  color: var(--muted);
  font-size: 14px;
}

footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 13.5px;
}

@media (max-width: 700px) {
  .boot {
    grid-template-columns: 1fr;
  }

  section {
    grid-row: auto !important;
    grid-column: 1;
    padding: 14px 16px 20px 54px;
    border-left: 0;
  }
}
</style>
