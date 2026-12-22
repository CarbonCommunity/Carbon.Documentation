<script setup lang="ts">
import { computed, ref } from 'vue'
import { EDITIONS, prefs, type Edition } from '../lib/prefs'
import { fileFor, findRelease, useReleases } from '../lib/releases'
import CopyButton from './CopyButton.vue'

const CHANNELS = [
  { tag: 'production_build', name: 'Production', who: 'Every normal server', branch: 'public' },
  { tag: 'edge_build', name: 'Edge', who: 'You want a fix that is not released yet', branch: 'public' },
  { tag: 'rustbeta_staging_build', name: 'Staging', who: 'Your Rust server is on the staging branch', branch: 'staging' },
  { tag: 'rustbeta_release_build', name: 'Release', who: 'Your Rust server is on the release branch', branch: 'release' },
  { tag: 'rustbeta_aux01_build', name: 'Aux 01', who: 'Your Rust server is on the aux01 branch', branch: 'aux01' },
  { tag: 'rustbeta_aux02_build', name: 'Aux 02', who: 'Your Rust server is on the aux02 branch', branch: 'aux02' },
  { tag: 'rustbeta_aux03_build', name: 'Aux 03', who: 'Your Rust server is on the aux03 branch', branch: 'aux03' },
  { tag: 'rustbeta_aux04_build', name: 'Aux 04', who: 'Your Rust server is on the aux04 branch', branch: 'aux04' },
]

const releases = useReleases()
const editions = Object.entries(EDITIONS) as [Edition, (typeof EDITIONS)[Edition]][]
const picked = ref('production_build')

const channels = computed(() => CHANNELS.map((channel) => ({ ...channel, release: findRelease(releases.value, channel.tag) })).filter((channel) => channel.release))
const channel = computed(() => channels.value.find((x) => x.tag === picked.value))
const file = computed(() => fileFor(channel.value?.release, prefs.os, prefs.edition))
/** The part of the file name between the system and the extension is what the command takes. */
const kind = computed(() => file.value?.match(/^Carbon\.(?:Windows|Linux)\.(.+?)\.(?:zip|tar\.gz)$/)?.[1])
const command = computed(() => (kind.value ? `c.changeversion ${picked.value.replace(/_build$/, '')} ${kind.value}` : null))
</script>

<template>
  <div class="channels">
    <fieldset>
      <legend>Move to</legend>
      <label v-for="x in channels" :key="x.tag" :class="{ on: x.tag === picked }">
        <input v-model="picked" type="radio" name="update-channel" :value="x.tag" />
        <span class="name">{{ x.name }}<small>{{ x.who }}</small></span>
        <span class="version">{{ x.release?.version }}</span>
      </label>
    </fieldset>

    <div class="result">
      <div class="segments" role="group" aria-label="The edition you run">
        <button v-for="[id, edition] in editions" :key="id" type="button" :aria-pressed="prefs.edition === id" @click="prefs.edition = id">{{ edition.short }}</button>
      </div>
      <div v-if="command" class="command">
        <code>{{ command }}</code>
        <CopyButton :text="command" label="Copy the command" />
      </div>
      <p v-else>{{ channel?.name }} has no {{ EDITIONS[prefs.edition].name }} build right now. Pick another channel.</p>
      <p v-if="command && channel?.release?.protocol">Built for Rust {{ channel.release.protocol }}, from the {{ channel.branch }} branch. Type <code>c.version</code> first and check that your server runs that version.</p>
    </div>
  </div>
</template>

<style scoped>
.channels {
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

fieldset {
  min-width: 0;
  margin: 0;
  padding: 14px 12px 8px;
  border: 0;
}

legend {
  float: left;
  width: 100%;
  padding: 0 8px 6px;
  color: var(--muted);
  font-size: 13.5px;
}

label {
  clear: both;
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 7px 8px;
  border-radius: var(--radius);
  cursor: pointer;
}

label:hover,
.on {
  background: var(--raised);
}

input {
  flex: none;
  margin: 0;
  accent-color: var(--ember);
}

.name {
  flex: 1;
  font-size: 15px;
  font-weight: 560;
  line-height: 1.4;
}

small {
  margin-left: 10px;
  color: var(--faint);
  font-size: 13.5px;
  font-weight: 400;
}

.version {
  color: var(--muted);
  font: 13px var(--mono);
}

.result {
  display: grid;
  gap: 12px;
  justify-items: start;
  padding: 16px 20px 18px;
  border-top: 1px solid var(--line-strong);
  border-radius: 0 0 var(--radius-large) var(--radius-large);
  background: var(--bg-sunken);
}

.command {
  display: flex;
  gap: 8px;
  align-items: center;
  max-width: 100%;
}

.prose .command code {
  padding: 0;
  background: none;
  font-size: 15px;
}

.channels .result p {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.55;
}

@media (max-width: 560px) {
  small {
    display: block;
    margin-left: 0;
  }
}
</style>
