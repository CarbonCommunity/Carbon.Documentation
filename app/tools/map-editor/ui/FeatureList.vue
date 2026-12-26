<script setup lang="ts">
import { Brush, Cable, Compass, Eye, Globe, Package, Route, ShieldCheck, Shovel, Users, X } from '@lucide/vue'
import type { Component } from 'vue'

/** What the editor can do, for whoever sees it for the first time. */
const emit = defineEmits<{ close: [] }>()

const FEATURES: { name: string; icon: Component; can: string[] }[] = [
  { name: 'Make a whole world', icon: Globe, can: ['Eight kinds of land, from 1,000 to 6,000 m', 'By your rules, with your own monuments', 'With Rust’s own generator in the Windows app'] },
  { name: 'Shape the land', icon: Shovel, can: ['Brushes for beaches, terraces and rain', 'Stamps of mountains, canyons and lakes', 'Height maps in and out, as PNG or RAW'] },
  { name: 'Paint it', icon: Brush, can: ['Ground, biomes, topology and water', 'Holes for caves and tunnels', 'See where trees, ore and animals spawn'] },
  { name: 'Place anything', icon: Package, can: ['Every prefab of the game, with its picture', 'Scatter many, or snap and line them up', 'Break monuments apart, use Steam skins'] },
  { name: 'Draw roads, rails and rivers', icon: Route, can: ['Click along the way, and close loops', 'The land evens out and is painted to fit', 'Move any point later, and the rest follows'] },
  { name: 'Bring it to life with Carbon', icon: Cable, can: ['Routes for the cargo ship and Bradleys', 'Wires between switches, doors and lights', 'Your own loot, shops and respawn times'] },
  { name: 'See it like in the game', icon: Eye, can: ['Rust’s own models, light, fog and weather', 'Walk around, and open the doors', 'Show what a server grows and spawns'] },
  { name: 'Build together', icon: Users, can: ['Up to eight others join with a link', 'See each other on the map as players', 'Chat, and undo only what you did'] },
  { name: 'Keep it safe', icon: ShieldCheck, can: ['A check that finds and repairs mistakes', 'Up to ten earlier versions to go back to', 'Saves a .map file any server can load'] },
  { name: 'Find your way', icon: Compass, can: ['A tutorial on the real map', 'Ctrl K finds every tool, prefab and place', 'Measure distance, height and slope'] },
]
</script>

<template>
  <section class="features" aria-labelledby="features-title">
    <div class="top">
      <h2 id="features-title">What you can do here</h2>
      <button type="button" class="icon" title="Hide this list" aria-label="Hide this list" @click="emit('close')"><X :size="14" /></button>
    </div>
    <ul class="groups">
      <li v-for="x in FEATURES" :key="x.name">
        <component :is="x.icon" class="sign" :size="18" aria-hidden="true" />
        <h3>{{ x.name }}</h3>
        <ul><li v-for="line in x.can" :key="line">{{ line }}</li></ul>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.features {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid rgb(255 255 255 / 0.08);
  background: var(--behind);
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.28);
  container-type: inline-size;
}

.top {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  padding: 11px 10px 9px 16px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 640;
  line-height: 1.3;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.groups {
  display: grid;
  gap: 18px 26px;
  padding: 16px;
  overflow-y: auto;
  scrollbar-width: thin;
}

@container (min-width: 500px) {
  .groups {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (min-width: 1150px) {
  .groups {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

.groups > li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-content: start;
  gap: 4px 10px;
}

.sign {
  margin-top: 1px;
  color: var(--ember);
}

.features .groups h3 {
  margin: 0;
  color: var(--text);
  font-size: 14.5px;
  font-weight: 620;
  line-height: 1.35;
  letter-spacing: 0;
}

.groups ul {
  display: grid;
  grid-column: 2;
  gap: 2px;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}
</style>
