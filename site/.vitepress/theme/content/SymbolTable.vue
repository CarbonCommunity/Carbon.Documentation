<script setup lang="ts">
import { Check, Minus } from '@lucide/vue'
import { computed, ref } from 'vue'
import { EDITIONS, prefs, type Edition } from '../lib/prefs'

/** Which compiler symbols a server sets. Follows the system and edition picked anywhere on the site. */
const BRANCHES = [
  { id: '', name: 'Normal' },
  { id: 'RUST_RELEASE', name: 'Release beta' },
  { id: 'RUST_STAGING', name: 'Staging' },
  { id: 'RUST_AUX01', name: 'Aux 01' },
  { id: 'RUST_AUX02', name: 'Aux 02' },
  { id: 'RUST_AUX03', name: 'Aux 03' },
  { id: 'RUST_AUX04', name: 'Aux 04' },
]
const branch = ref(BRANCHES[0].id)
const editions = Object.entries(EDITIONS) as [Edition, (typeof EDITIONS)[Edition]][]

const symbols = computed(() => [
  { name: 'CARBON', isSet: true, means: 'The plugin is compiled by Carbon' },
  { name: 'RUST', isSet: true, means: 'Always there' },
  { name: 'OXIDE_PUBLICIZED', isSet: prefs.edition !== 'vanilla', means: 'Oxide code is available' },
  { name: 'MINIMAL', isSet: prefs.edition === 'minimal', means: 'Carbon Minimal' },
  { name: 'WIN', isSet: prefs.os === 'windows', means: 'Windows server' },
  { name: 'UNIX', isSet: prefs.os === 'linux', means: 'Linux server' },
  ...(branch.value ? [{ name: branch.value, isSet: true, means: 'The Rust beta branch Carbon was built for' }] : []),
])
</script>

<template>
  <div class="symbols">
    <div class="pick">
      <div class="segments" role="group" aria-label="System">
        <button type="button" :aria-pressed="prefs.os === 'windows'" @click="prefs.os = 'windows'">Windows</button>
        <button type="button" :aria-pressed="prefs.os === 'linux'" @click="prefs.os = 'linux'">Linux</button>
      </div>
      <div class="segments" role="group" aria-label="Edition">
        <button v-for="[id, edition] in editions" :key="id" type="button" :aria-pressed="prefs.edition === id" @click="prefs.edition = id">{{ edition.short }}</button>
      </div>
      <select v-model="branch" class="field" aria-label="Rust branch">
        <option v-for="x in BRANCHES" :key="x.id" :value="x.id">{{ x.name }}</option>
      </select>
    </div>
    <ul>
      <li v-for="symbol in symbols" :key="symbol.name" :class="{ unset: !symbol.isSet }">
        <Check v-if="symbol.isSet" :size="16" aria-hidden="true" /><Minus v-else :size="16" aria-hidden="true" />
        <code>{{ symbol.name }}</code>
        <span>{{ symbol.means }}</span>
        <span class="sr-only">{{ symbol.isSet ? 'set' : 'not set' }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.symbols {
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.pick {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line);
}

.pick .field {
  width: auto;
  min-height: 36px;
  padding: 4px 10px;
  font-size: 14px;
}

.symbols ul {
  margin: 0;
  padding: 8px 0;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 16px 170px 1fr;
  align-items: center;
  gap: 12px;
  margin: 0 !important;
  padding: 6px 18px;
  font-size: 15px;
}

li svg {
  color: var(--good);
}

li span {
  color: var(--muted);
}

li code {
  justify-self: start;
}

.unset {
  opacity: 0.5;
}

.unset svg {
  color: var(--faint);
}

.unset code {
  text-decoration: line-through;
}

@media (max-width: 560px) {
  li {
    grid-template-columns: 16px 1fr;
  }

  li span:not(.sr-only) {
    grid-column: 2;
    margin-top: -8px;
    font-size: 14px;
  }
}
</style>
