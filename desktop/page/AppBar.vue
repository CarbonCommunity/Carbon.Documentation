<script setup lang="ts">
import { computed } from 'vue'
import Rotor from '@/shell/Rotor.vue'
import type { ToolId } from '@/tools/map-editor/model/desktop'
import { PAGES } from './tool'
import { isUpdateOpen, update } from './updates'

/** On top of every window. The Map Editor hides it while a map is open, as it does with the site's, and has the logo in its own bar. */
defineProps<{ current: ToolId }>()
const [home, ...tools] = PAGES

/** The way to everything about new versions. It only stands out when there is one. */
const version = computed(() => {
  const x = update.value
  if (!x) return ''
  if (x.state === 'loading') return `Downloading ${Math.floor(x.part * 100)}%`
  return { none: `Version ${x.current}`, available: 'Update available', ready: 'Restart to update', blocked: 'Update available' }[x.state]
})
</script>

<template>
  <header class="bar">
    <a class="home" :href="home!.path" :aria-current="current === 'home' ? 'page' : undefined"><Rotor /> Carbon Suite</a>
    <nav aria-label="Tools">
      <a v-for="x in tools" :key="x.id" :href="x.path" :aria-current="x.id === current ? 'page' : undefined">{{ x.name }}</a>
    </nav>
    <button v-if="version" type="button" class="version" :class="{ new: update?.state !== 'none' }" :aria-expanded="isUpdateOpen" @click="isUpdateOpen = !isUpdateOpen">{{ version }}</button>
  </header>
</template>

<style scoped>
.bar {
  position: sticky;
  top: 0;
  z-index: 50;
  display: flex;
  align-items: stretch;
  gap: 14px;
  height: var(--bar);
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
  font-size: 13.5px;
  font-stretch: 95%;
  user-select: none;
}

.home {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 680;
}

.rotor {
  width: 18px;
  color: var(--ember);
}

nav {
  display: flex;
}

nav a {
  display: flex;
  align-items: center;
  padding: 0 10px;
  white-space: nowrap;
  color: var(--muted);
  font-weight: 540;
}

nav a:hover {
  background: var(--raised);
  color: var(--text);
}

nav [aria-current] {
  color: var(--text);
  box-shadow: inset 0 -2px var(--ember);
}

.version {
  margin-left: auto;
  padding: 0 10px;
  color: var(--faint, var(--muted));
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.version:hover {
  background: var(--raised);
  color: var(--text);
}

.version.new {
  color: var(--ember);
  font-weight: 620;
}

button:focus-visible,
a:focus-visible {
  outline-offset: -2px;
}
</style>
