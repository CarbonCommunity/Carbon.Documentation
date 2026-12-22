<script setup lang="ts">
import { ArrowRight, ArrowUpRight } from '@lucide/vue'
import { sceneStyle } from '../../lib/scenes'
import { rustlas } from '../../nav'

const carbon = [
  { text: 'Hooks', link: '/references/hooks/', summary: 'What your plugin can react to, with a method to paste for each one' },
  { text: 'Console commands', link: '/references/commands/', summary: 'Commands and variables of Carbon and its modules, and who can use them' },
  { text: 'Launch switches', link: '/references/switches/', summary: 'Options for the line that starts your server' },
  { text: 'Modules', link: '/modules/', summary: 'What each built-in module does and every setting it has' },
  { text: 'API', link: '/api/', summary: 'The classes and methods a plugin can use' },
  { text: 'Release notes', link: '/references/release-notes/', summary: 'What changed in every version' },
  { text: 'Commits', link: '/references/commits/', summary: 'What is being worked on right now' },
  { text: 'Metadata API', link: '/references/metadata/', summary: 'These lists as JSON for your own scripts' },
]
</script>

<template>
  <ul class="pictured">
    <li v-for="x in carbon" :key="x.link">
      <a class="plain scene-link" :href="x.link" :style="sceneStyle(x.link)"
        ><strong>{{ x.text }}</strong
        ><span>{{ x.summary }}</span
        ><ArrowRight :size="17"
      /></a>
    </li>
  </ul>

  <h2 id="rust">Rust’s own data</h2>
  <p>Items, prefabs and the game’s commands are on Rustlas, updated with every game build.</p>
  <ul>
    <li v-for="x in rustlas" :key="x.link">
      <a class="plain" :href="x.link" target="_blank" rel="noopener"
        ><strong>{{ x.text }}</strong
        ><span>{{ x.summary }}</span
        ><ArrowUpRight :size="17"
      /></a>
    </li>
  </ul>
</template>

<style scoped>
ul {
  padding: 0;
  margin-top: 28px;
  border-top: 1px solid var(--line);
  list-style: none;
}

li {
  margin: 0;
}

li a {
  display: grid;
  grid-template-columns: minmax(200px, 0.36fr) 1fr auto;
  gap: 24px;
  align-items: baseline;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}

.pictured {
  display: grid;
  gap: 10px;
  border: 0;
}

.pictured a {
  padding: 16px 20px;
  border: 1px solid var(--line);
}

.pictured a:hover {
  border-color: var(--line-strong);
}

strong {
  font-size: 18px;
  font-stretch: 108%;
  font-weight: 620;
}

span {
  color: var(--muted);
  font-size: 15.5px;
}

svg {
  align-self: center;
  color: var(--faint);
}

a:hover :is(strong, svg) {
  color: var(--ember);
}

@media (max-width: 640px) {
  li a {
    grid-template-columns: 1fr auto;
    gap: 2px 16px;
  }

  span {
    grid-row: 2;
  }

  svg {
    grid-row: 1 / 3;
    grid-column: 2;
  }
}
</style>
