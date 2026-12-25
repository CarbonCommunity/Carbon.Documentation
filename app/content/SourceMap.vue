<script setup lang="ts">
/** The projects under src/ in Carbon's repository. Picking one marks what it builds on and what builds on it. */
import { computed, ref } from 'vue'

interface Project {
  name: string
  path: string
  what: string
  uses?: string[]
}

const repo = 'https://github.com/CarbonCommunity/Carbon/tree/main/src/'

const groups: { title: string; projects: Project[] }[] = [
  {
    title: 'Starts Carbon',
    projects: [
      { name: 'Preloader', path: 'Carbon.Components/Carbon.Preloader', what: 'The first managed code that runs. Updates Carbon, then starts Startup.', uses: ['SDK'] },
      { name: 'Startup', path: 'Carbon.Components/Carbon.Startup', what: 'Makes Rust’s private members public in memory and tidies files from older versions.', uses: ['SDK', 'Publicizer.Shared'] },
      { name: 'Bootstrap', path: 'Carbon.Components/Carbon.Bootstrap', what: 'Creates the services and patches the few Rust methods Carbon needs to start.', uses: ['SDK', 'Common', 'Compat'] },
      { name: 'Ferrite', path: 'Carbon.Components/Carbon.Ferrite', what: 'The entry point on Rust’s new engine, instead of Doorstop.' },
    ],
  },
  {
    title: 'The framework',
    projects: [
      { name: 'Carbon', path: 'Carbon', what: 'Carbon.dll. A few lines that create Community.', uses: ['SDK', 'Common'] },
      { name: 'Common', path: 'Carbon.Components/Carbon.Common', what: 'Nearly everything: plugins, compiler, hooks, commands, UI, admin panel, web panel. Start reading here.', uses: ['SDK', 'Startup', 'Test', 'Profiler', 'SourceGenerators', 'Generator.Shared', 'CompilerPolyfills.Shared'] },
      { name: 'SDK', path: 'Carbon.Components/Carbon.SDK', what: 'The contracts the other projects share: addon interfaces, event names, hook attributes.' },
      { name: 'Test', path: 'Carbon.Components/Carbon.Test', what: 'The attributes and classes for tests that run on a server.', uses: ['SDK'] },
    ],
  },
  {
    title: 'Added on top',
    projects: [
      { name: 'Oxide', path: 'Carbon.Components/Carbon.Oxide', what: 'Everything Oxide: permissions, timers, config files, the Oxide API. The only project that may mention Oxide by name.', uses: ['SDK', 'Common', 'Compat', 'SourceGenerators'] },
      { name: 'Modules', path: 'Carbon.Components/Carbon.Modules', what: 'The optional modules: Vanish, Whitelist, GatherManager, StackManager and others.', uses: ['SDK', 'Common', 'SourceGenerators'] },
      { name: 'Compat', path: 'Carbon.Components/Carbon.Compat', what: 'Rewrites DLLs built for something older so they run on today’s Rust and Carbon.', uses: ['SDK', 'Common'] },
      { name: 'Proxy', path: 'Carbon.Components/Carbon.Proxy', what: 'Old names of a few Rust methods, so plugins that still use them compile.', uses: ['SDK'] },
    ],
  },
  {
    title: 'Hooks',
    projects: [
      { name: 'Hooks.Base', path: 'Carbon.Hooks/Carbon.Hooks.Base', what: 'Hooks Carbon itself can’t run without.', uses: ['SDK', 'Carbon', 'Common'] },
      { name: 'Hooks.Community', path: 'Carbon.Hooks/Carbon.Hooks.Community', what: 'Hooks Carbon adds. New ones go here.', uses: ['SDK', 'Carbon'] },
      { name: 'Hooks.Oxide', path: 'Carbon.Hooks/Carbon.Hooks.Oxide', what: 'Oxide’s hooks as generated C#. A normal build downloads the finished DLL.', uses: ['SDK', 'Carbon', 'Oxide'] },
      { name: 'Hooks.Generator', path: 'Carbon.Hooks/Carbon.Hooks.Generator', what: 'Turns Oxide’s hook list into the C# above.' },
    ],
  },
  {
    title: 'Tools and tests',
    projects: [
      { name: 'Runner', path: 'Carbon.Tools/Carbon.Runner', what: 'Runs the build scripts, which are C# files in tools/build/runners.' },
      { name: 'Publicizer', path: 'Carbon.Tools/Carbon.Publicizer', what: 'The same publicizing as a command-line tool.', uses: ['Publicizer.Shared'] },
      { name: 'Publicizer.Shared', path: 'Carbon.Tools/Carbon.Publicizer.Shared', what: 'Source shared by Startup and the tool: makes members public and adds the call into Carbon.' },
      { name: 'SourceGenerators', path: 'Carbon.Tools/Carbon.SourceGenerators', what: 'Writes the hook switch for modules and plugins inside the repository.', uses: ['Generator.Shared'] },
      { name: 'Generator.Shared', path: 'Carbon.Tools/Carbon.Generator.Shared', what: 'Hook ids and the text of the hook switch. Shared source.' },
      { name: 'CompilerPolyfills.Shared', path: 'Carbon.Tools/Carbon.CompilerPolyfills.Shared', what: 'Types that newer C# features need and the old runtime lacks.' },
      { name: 'CompilerPolyfills.Generator', path: 'Carbon.Tools/Carbon.CompilerPolyfills.Generator', what: 'Adds those types to plugins when they compile.', uses: ['CompilerPolyfills.Shared'] },
      { name: 'Tests', path: 'Carbon.Tests', what: 'Downloads a real Rust server, installs a build and runs the test plugins on it.' },
      { name: 'Profiler', path: 'Carbon.Profiler', what: 'The profiler as its own Harmony mod, also used by Carbon.', uses: ['SDK'] },
      { name: 'Native', path: 'Carbon.Native', what: 'The profiler’s native half, written in the Rust language. A Git submodule.' },
    ],
  },
]

const projects = groups.flatMap((g) => g.projects)
const selected = ref('Common')
const project = computed(() => projects.find((p) => p.name === selected.value)!)
const usedBy = computed(() => projects.filter((p) => p.uses?.includes(selected.value)).map((p) => p.name))

const relation = (name: string) => (project.value.uses?.includes(name) ? 'uses' : usedBy.value.includes(name) ? 'used' : undefined)
</script>

<template>
  <div class="map">
    <div class="groups">
      <div v-for="group in groups" :key="group.title" role="group" :aria-label="group.title">
        <h4>{{ group.title }}</h4>
        <button
          v-for="p in group.projects"
          :key="p.name"
          type="button"
          :aria-pressed="selected === p.name"
          :class="relation(p.name)"
          @click="selected = p.name"
        >
          {{ p.name }}
        </button>
      </div>
    </div>
    <div class="detail" aria-live="polite">
      <p class="name">
        {{ project.path.split('/').at(-1) }}
        <a class="button small plain" :href="repo + project.path" target="_blank" rel="noreferrer">Open on GitHub</a>
      </p>
      <p>{{ project.what }}</p>
      <dl>
        <div>
          <dt class="uses">Builds on</dt>
          <dd>{{ project.uses?.join(', ') ?? 'No other project here' }}</dd>
        </div>
        <div>
          <dt class="used">Used by</dt>
          <dd>{{ usedBy.join(', ') || 'No other project here' }}</dd>
        </div>
      </dl>
    </div>
  </div>
</template>

<style scoped>
.map {
  margin: 24px 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.groups {
  display: grid;
  gap: 14px;
  padding: 20px;
}

.groups > div {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.map h4 {
  width: 128px;
  margin: 0;
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 500;
}

.groups > div > button {
  padding: 5px 11px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--raised);
  font-size: 14px;
  line-height: 1.5;
  cursor: pointer;
}

.groups > div > button:hover {
  border-color: var(--muted);
}

.groups > div > button.uses {
  border-color: var(--info);
}

.groups > div > button.used {
  border-color: var(--good);
}

.groups > div > button[aria-pressed='true'] {
  border-color: var(--ember);
  background: var(--ember-tint);
  color: var(--ember);
}

.detail {
  padding: 18px 20px 20px;
  border-top: 1px solid var(--line);
}

.detail p {
  margin: 0 0 14px;
  font-size: 15px;
  line-height: 1.6;
}

.detail .name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
  font-size: 17px;
  font-weight: 640;
}

dl {
  display: grid;
  gap: 6px;
  margin: 16px 0 0;
  font-size: 14px;
  line-height: 1.55;
}

dl > div {
  display: grid;
  grid-template-columns: 110px 1fr;
}

dt::before {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 8px;
  border: 2px solid var(--info);
  border-radius: var(--radius);
  content: '';
}

dt.used::before {
  border-color: var(--good);
}

dt {
  color: var(--muted);
  font-weight: 400;
}

dd {
  margin: 0;
}

@media (max-width: 700px) {
  .map h4 {
    width: 100%;
  }
}
</style>
