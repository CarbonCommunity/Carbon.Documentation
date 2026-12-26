<script setup lang="ts">
import Rotor from '@/shell/Rotor.vue'
import type { ToolId } from '@/tools/map-editor/model/desktop'
import { PAGES } from './tool'

/** On top of every window. The Map Editor hides it while a map is open, as it does with the site's, and has the logo in its own bar. */
defineProps<{ current: ToolId }>()
const [home, ...tools] = PAGES
</script>

<template>
  <header class="bar">
    <a class="home" :href="home!.path" :aria-current="current === 'home' ? 'page' : undefined"><Rotor /> Carbon Suite</a>
    <nav aria-label="Tools">
      <a v-for="x in tools" :key="x.id" :href="x.path" :aria-current="x.id === current ? 'page' : undefined">{{ x.name }}</a>
    </nav>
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

a:focus-visible {
  outline-offset: -2px;
}
</style>
