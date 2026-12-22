<script setup lang="ts">
import { EDITIONS, prefs, type Edition } from '../lib/prefs'
import EditionLayers from '../content/EditionLayers.vue'

const about: Record<Edition, { fits: string; plugins: string }> = {
  carbon: { fits: 'Most servers. Every Oxide plugin you already have keeps working, next to plugins written for Carbon.', plugins: 'Carbon and Oxide plugins' },
  vanilla: { fits: 'Servers that only run plugins written for Carbon and want none of the Oxide code underneath.', plugins: 'Plugins written for Vanilla' },
  minimal: { fits: 'Servers that bring their own tools. No admin panel and no optional modules.', plugins: 'Carbon and Oxide plugins' },
}

const editions = Object.entries(EDITIONS) as [Edition, (typeof EDITIONS)[Edition]][]
</script>

<template>
  <section class="editions scene-band" style="--scene: url(/scenes/workbenches.webp)">
    <div>
      <h2>One framework, three editions</h2>
      <p class="intro">Pick by the plugins you want to run.</p>
      <div class="choices" role="group" aria-label="Carbon edition">
        <button v-for="[id, edition] in editions" :key="id" type="button" :class="['edition', id]" :aria-pressed="prefs.edition === id" @click="prefs.edition = id">
          <strong>{{ edition.name }}</strong>
          <span>{{ about[id].fits }}</span>
        </button>
      </div>
      <p class="more"><a class="button" href="/owners/editions">Compare editions</a></p>
    </div>
    <EditionLayers />
  </section>
</template>

<style scoped>
h2 {
  font-size: clamp(27px, 3.4vw, 38px);
  font-stretch: 114%;
  font-weight: 680;
  letter-spacing: -0.025em;
}

.editions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 72px;
  align-items: center;
}

.intro {
  max-width: 34rem;
  margin-top: 12px;
  color: var(--muted);
}

.choices {
  display: grid;
  gap: 4px;
  margin: 28px 0 0 -20px;
}

.edition {
  --tone: var(--edition-carbon);
  position: relative;
  padding: 14px 20px;
  border-radius: var(--radius);
  text-align: left;
  transition: background 0.15s;
}

.vanilla {
  --tone: var(--edition-vanilla);
}

.minimal {
  --tone: var(--edition-minimal);
}

.edition strong {
  display: block;
  font-size: 18px;
  font-stretch: 108%;
  font-weight: 640;
}

.edition span {
  color: var(--muted);
  font-size: 15px;
  line-height: 1.55;
}

.edition:hover {
  background: var(--surface);
}

.edition[aria-pressed='true'] {
  background: var(--surface);
  box-shadow: inset 3px 0 var(--tone);
}

.edition[aria-pressed='true'] strong {
  color: var(--tone);
}

.more {
  margin-top: 24px;
}

@media (max-width: 960px) {
  .editions {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }

  .choices {
    margin-left: 0;
  }
}
</style>
