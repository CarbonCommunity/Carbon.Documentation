<script setup lang="ts">
import { EDITIONS, prefs, type Edition } from '../lib/prefs'

const editions = Object.entries(EDITIONS) as [Edition, (typeof EDITIONS)[Edition]][]
</script>

<template>
  <section class="setup" aria-label="Your setup">
    <p>Your setup</p>
    <div class="segments" role="group" aria-label="Operating system">
      <button type="button" :aria-pressed="prefs.os === 'windows'" @click="prefs.os = 'windows'">Windows</button>
      <button type="button" :aria-pressed="prefs.os === 'linux'" @click="prefs.os = 'linux'">Linux</button>
    </div>
    <div class="segments" role="group" aria-label="Carbon edition">
      <button v-for="[id, edition] in editions" :key="id" type="button" :title="`${edition.name}: ${edition.tagline}`" :aria-pressed="prefs.edition === id" @click="prefs.edition = id">
        {{ edition.short }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.setup {
  display: grid;
  gap: 6px;
}

p {
  color: var(--faint);
  font-size: 13px;
}

.segments {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
}

.segments > button {
  padding-inline: 4px;
  font-size: 13px;
}
</style>
