<script setup lang="ts">
/** What each edition is made of, stacked from the game up. Follows the edition picked anywhere on the site. */
const layers = [
  { id: 'plugins', name: 'Your plugins', what: 'Written for Carbon', also: 'or for Oxide' },
  { id: 'oxide', name: 'Oxide package', what: 'Permissions, timers, config and data files, translations' },
  { id: 'modules', name: 'Admin panel and optional modules', what: 'Vanish, whitelist, gather rates and more' },
  { id: 'core', name: 'Carbon', what: 'Compiles plugins, reloads them on save, runs the hooks' },
  { id: 'rust', name: 'Rust Dedicated Server', what: 'The game, untouched on disk' },
]
</script>

<template>
  <ol class="layers" aria-label="What this edition contains, from your plugins down to the game">
    <li v-for="layer in layers" :key="layer.id" :class="layer.id">
      <strong>{{ layer.name }}</strong>
      <span>{{ layer.what }} <em v-if="layer.also">{{ layer.also }}</em></span>
      <small v-if="layer.id === 'oxide' || layer.id === 'modules'">Not in this edition</small>
    </li>
  </ol>
</template>

<style scoped>
.layers {
  --tone: var(--edition-carbon);
  display: grid;
  gap: 6px;
  padding: 0;
  margin: 0;
  list-style: none;
}

html[data-edition='vanilla'] .layers {
  --tone: var(--edition-vanilla);
}

html[data-edition='minimal'] .layers {
  --tone: var(--edition-minimal);
}

li {
  position: relative;
  margin: 0;
  padding: 16px 20px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: var(--lift);
  transition:
    opacity 0.25s,
    background 0.25s,
    border-color 0.25s;
}

strong {
  display: block;
  font-size: 17px;
  font-stretch: 108%;
  font-weight: 640;
  line-height: 1.4;
}

span {
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
}

em {
  font-style: normal;
}

small {
  position: absolute;
  top: 18px;
  right: 20px;
  display: none;
  font-size: 13px;
}

.core {
  padding-block: 26px;
  border-color: var(--tone);
  background: var(--tone);
}

.core strong,
.core span {
  color: #1a100c;
}

.plugins {
  border-style: dashed;
  background: none;
}

.rust {
  background: var(--bg-sunken);
}

html[data-edition='vanilla'] .oxide,
html[data-edition='minimal'] .modules {
  border-style: dashed;
  border-color: var(--line);
  background: none;
}

html[data-edition='vanilla'] .oxide > :not(small),
html[data-edition='minimal'] .modules > :not(small) {
  opacity: 0.45;
}

html[data-edition='vanilla'] .oxide small,
html[data-edition='minimal'] .modules small {
  display: block;
}

html[data-edition='vanilla'] .plugins em {
  display: none;
}
</style>
