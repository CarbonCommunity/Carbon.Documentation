<script setup lang="ts">
import { Download } from '@lucide/vue'
import { computed, ref } from 'vue'
import { EDITIONS, prefs, type Edition } from '../lib/prefs'
import { downloadUrl, fileFor, findRelease, major, useReleases } from '../lib/releases'

const CHANNELS = [
  { tag: 'production_build', name: 'Stable', for: 'For the normal Rust server branch. Take this one.' },
  { tag: 'edge_build', name: 'Edge', for: 'For the normal branch, with changes from the last few days.' },
  { tag: 'rustbeta_staging_build', name: 'Rust Staging', for: 'For servers on the staging branch.' },
  { tag: 'rustbeta_release_build', name: 'Rust Release', for: 'For servers on the release branch.' },
  { tag: 'rustbeta_aux01_build', name: 'Aux 01', for: 'For servers on the aux01 branch.' },
  { tag: 'rustbeta_aux02_build', name: 'Aux 02', for: 'For servers on the aux02 branch.' },
  { tag: 'rustbeta_aux03_build', name: 'Aux 03', for: 'For servers on the aux03 branch.' },
  { tag: 'rustbeta_aux04_build', name: 'Aux 04', for: 'For servers on the aux04 branch.' },
]

const releases = useReleases()
const editions = Object.entries(EDITIONS) as [Edition, (typeof EDITIONS)[Edition]][]
const picked = ref('production_build')

const channels = computed(() => CHANNELS.map((channel) => ({ ...channel, release: findRelease(releases.value, channel.tag) })).filter((channel) => channel.release))
const channel = computed(() => channels.value.find((x) => x.tag === picked.value) ?? channels.value[0])
const file = computed(() => fileFor(channel.value?.release, prefs.os, prefs.edition))
const instead = computed(() => (file.value ? null : channels.value.find((x) => fileFor(x.release, prefs.os, prefs.edition))))

const built = computed(() => new Date((channel.value?.release?.date ?? 0) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))
</script>

<template>
  <div class="downloads">
    <div class="row">
      <span id="dl-os">System</span>
      <div class="segments" role="group" aria-labelledby="dl-os">
        <button type="button" :aria-pressed="prefs.os === 'windows'" @click="prefs.os = 'windows'">Windows</button>
        <button type="button" :aria-pressed="prefs.os === 'linux'" @click="prefs.os = 'linux'">Linux</button>
      </div>
    </div>
    <div class="row">
      <span id="dl-edition">Edition</span>
      <div>
        <div class="segments" role="group" aria-labelledby="dl-edition">
          <button v-for="[id, edition] in editions" :key="id" type="button" :aria-pressed="prefs.edition === id" @click="prefs.edition = id">{{ edition.name.replace(/^Carbon (?!\+)/, '') }}</button>
        </div>
        <small>{{ EDITIONS[prefs.edition].tagline }}. <a href="/owners/editions">Which one?</a></small>
      </div>
    </div>
    <div class="row">
      <label for="dl-channel">Build</label>
      <div>
        <select id="dl-channel" v-model="picked" class="field">
          <option v-for="x in channels" :key="x.tag" :value="x.tag">{{ x.name }} ({{ x.release?.version }})</option>
        </select>
        <small>{{ channel?.for }}</small>
      </div>
    </div>

    <div class="result">
      <template v-if="file && channel?.release">
        <a class="button primary" :href="downloadUrl(channel.tag, file)"><Download :size="17" /> Download {{ channel.release.version }}</a>
        <p>
          <code>{{ file }}</code
          ><br />Built {{ built }} for Rust {{ channel.release.protocol }}
        </p>
      </template>
      <template v-else>
        <p class="missing">
          {{ channel?.name }} has no {{ EDITIONS[prefs.edition].name }} build{{ prefs.edition === 'vanilla' && major(channel?.release) < 3 ? ' yet, it starts with 3.0' : '' }}.
          <button v-if="instead" type="button" class="button small" @click="picked = instead.tag">Use {{ instead.name }} ({{ instead.release?.version }})</button>
        </p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.downloads {
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  gap: 16px;
  align-items: baseline;
  padding: 14px 20px;
}

.row + .row {
  padding-top: 0;
}

.row > span,
label {
  color: var(--muted);
  font-size: 14.5px;
}

small {
  display: block;
  margin-top: 6px;
  color: var(--faint);
  font-size: 13.5px;
}

small a {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.segments {
  justify-self: start;
  flex-wrap: wrap;
}

select {
  max-width: 320px;
}

.result {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
  align-items: center;
  padding: 18px 20px;
  border-top: 1px solid var(--line);
}

.result p {
  margin: 0;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.6;
}

.result .missing {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  font-size: 15px;
}

@media (max-width: 560px) {
  .row {
    grid-template-columns: 1fr;
    gap: 6px;
  }
}
</style>
