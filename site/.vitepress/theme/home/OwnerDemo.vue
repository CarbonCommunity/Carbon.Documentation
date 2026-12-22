<script setup lang="ts">
import { FileCode, FolderOpen, Plus, X } from '@lucide/vue'
import { ref } from 'vue'
import Rotor from '../shell/Rotor.vue'
import DemoConsole, { type Line } from './DemoConsole.vue'

interface Plugin {
  file: string
  does: string
  prints: string
  compile: number
  installed: boolean
}

const plugins = ref<Plugin[]>([
  { file: 'Welcome.cs', does: 'Greets everyone who joins', prints: 'Welcome v1.0.0 by You', compile: 214, installed: true },
  { file: 'Homes.cs', does: 'Players can set a home', prints: 'Homes v2.3.1 by You', compile: 386, installed: false },
  { file: 'StarterKit.cs', does: 'Tools for new players', prints: 'Starter Kit v1.4.0 by You', compile: 271, installed: false },
])

let id = 0
const lines = ref<Line[]>([{ id: id++, text: 'Loaded plugin Welcome v1.0.0 by You [214ms]' }])
const turns = ref(0)

function toggle(plugin: Plugin) {
  plugin.installed = !plugin.installed
  turns.value++
  lines.value.push({
    id: id++,
    text: plugin.installed ? `Loaded plugin ${plugin.prints} [${plugin.compile}ms]` : `Unloaded plugin ${plugin.prints}`,
  })
}
</script>

<template>
  <div class="window">
    <header><FolderOpen :size="16" /> carbon/plugins <Rotor class="end" :turns="turns" /></header>
    <ul>
      <li v-for="plugin in plugins" :key="plugin.file" :class="{ installed: plugin.installed }">
        <FileCode :size="18" />
        <span class="name">{{ plugin.file }}<small>{{ plugin.does }}</small></span>
        <button type="button" class="button small" :aria-label="`${plugin.installed ? 'Take out' : 'Drop in'} ${plugin.file}`" @click="toggle(plugin)">
          <X v-if="plugin.installed" :size="14" /><Plus v-else :size="14" />
          {{ plugin.installed ? 'Take out' : 'Drop in' }}
        </button>
      </li>
    </ul>
    <DemoConsole :lines="lines" />
  </div>
</template>

<style scoped>
@import './demo.css';

.end {
  margin: 0 8px 0 auto;
}

ul {
  padding: 8px;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 60px;
  padding: 0 8px 0 10px;
  border-radius: var(--radius);
  color: var(--faint);
}

li > svg {
  flex: none;
}

.name {
  flex: 1;
  font: 14px/1.4 var(--mono);
}

small {
  display: block;
  font: 13.5px/1.4 var(--font);
}

/* Not in the folder yet. */
li:not(.installed) .name {
  opacity: 0.75;
}

.installed {
  color: var(--ember);
}

.installed .name {
  color: var(--text);
}

.installed small {
  color: var(--muted);
}

.button {
  width: 104px;
}
</style>
