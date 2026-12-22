<script setup lang="ts">
import { ArrowRight, ArrowUpRight } from '@lucide/vue'
import { rustlas, tools } from '../nav'
import { sceneStyle } from '../lib/scenes'
import { prefs } from '../lib/prefs'
import { data as facts } from './home.data'
import DeveloperDemo from './DeveloperDemo.vue'
import Editions from './Editions.vue'
import OwnerDemo from './OwnerDemo.vue'
import ReleaseLine from '../content/ReleaseLine.vue'

const shownTools = tools.filter((tool) => tool.text !== 'Changelog Generator')
</script>

<template>
  <div class="home">
    <section class="hero">
      <div class="pitch">
        <h1>Run plugins on your Rust server</h1>
        <p class="lead">Carbon is a free modding framework for Rust. Put a plugin in a folder and it’s live. Change it, and it’s live again. No restart.</p>
        <div class="paths" role="group" aria-label="What brings you here?">
          <a href="/owners/install" class="path owner" @mouseenter="prefs.audience = 'owner'" @focus="prefs.audience = 'owner'">
            <strong>I run a server</strong><span>Install Carbon and add your first plugin</span><ArrowRight :size="20" />
          </a>
          <a href="/devs/first-plugin" class="path developer" @mouseenter="prefs.audience = 'developer'" @focus="prefs.audience = 'developer'">
            <strong>I write plugins</strong><span>Go from an empty file to a working command</span><ArrowRight :size="20" />
          </a>
        </div>
        <ReleaseLine class="release" />
      </div>
      <div class="demo">
        <OwnerDemo class="for-owner" />
        <DeveloperDemo class="for-developer" />
        <p class="hint for-owner">Try it: drop a plugin into the folder.</p>
        <p class="hint for-developer">Try it: change the message and save. Then click the semicolon and save again.</p>
      </div>
    </section>

    <Editions />

    <section class="modules">
      <div class="heading">
        <h2>Already inside</h2>
        <p>Carbon ships with {{ facts.modules.length }} modules. The ones marked “on” work right after you install it. The rest you switch on when you want them.</p>
        <a class="button" href="/modules/">All modules</a>
      </div>
      <ul>
        <li v-for="module in facts.modules" :key="module.slug">
          <a class="scene-link" :href="`/modules/${module.slug}`" :style="sceneStyle(`/modules/${module.slug}`)">
            <strong>{{ module.name }} <span v-if="module.on" class="tag good">on</span></strong>
            <span>{{ module.summary }}</span>
          </a>
        </li>
      </ul>
    </section>

    <section class="developers scene-band" style="--scene: url(/scenes/blueprint.webp)">
      <div class="heading">
        <h2>All of Carbon, written down</h2>
        <p>Every guide starts with code you can paste into a file and run. The reference is read straight from Carbon’s source, so it can’t fall behind.</p>
      </div>
      <ul>
        <li><a href="/references/hooks/"><strong>{{ facts.hooks }}</strong><span>hooks to react to the game</span></a></li>
        <li><a href="/api/"><strong>{{ facts.types }}</strong><span>types you can use from a plugin</span></a></li>
        <li><a href="/references/commands/"><strong>{{ facts.commands }}</strong><span>console commands and settings</span></a></li>
      </ul>
    </section>

    <section class="tools">
      <h2>Tools that run in your browser</h2>
      <ul>
        <li v-for="tool in shownTools" :key="tool.link">
          <a class="scene-link" :href="tool.link" :style="sceneStyle(tool.link)"><strong>{{ tool.text }}</strong><span>{{ tool.summary }}</span><ArrowRight :size="18" /></a>
        </li>
      </ul>
    </section>

    <section class="rust scenic" style="--scene: url(/scenes/loot.webp)">
      <div>
        <h2>Looking for an item, a prefab or a convar?</h2>
        <p>Rust’s own data lives on Rustlas now, updated with every game build.</p>
      </div>
      <ul>
        <li v-for="link in rustlas" :key="link.link">
          <a :href="link.link" target="_blank" rel="noopener"><strong>{{ link.text }}</strong> <ArrowUpRight :size="15" /></a>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.home {
  display: grid;
  gap: clamp(88px, 12vw, 152px);
  max-width: var(--page);
  margin: 0 auto;
  padding: clamp(40px, 6vw, 84px) 24px 24px;
}

h1 {
  max-width: 11ch;
  font-size: clamp(42px, 6.4vw, 78px);
  font-stretch: 118%;
  font-weight: 720;
  line-height: 0.99;
  letter-spacing: -0.035em;
}

h2 {
  font-size: clamp(27px, 3.4vw, 38px);
  font-stretch: 114%;
  font-weight: 680;
  letter-spacing: -0.025em;
}

/* ---------- Hero ---------- */

.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.92fr);
  gap: 64px;
  align-items: center;
}

.lead {
  max-width: 31rem;
  margin-top: 24px;
  color: var(--muted);
  font-size: 19px;
  line-height: 1.55;
}

.paths {
  display: grid;
  max-width: 31rem;
  margin-top: 36px;
  border-top: 1px solid var(--line-strong);
}

.path {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  padding: 16px 0;
  border-bottom: 1px solid var(--line-strong);
}

.path strong {
  font-size: 20px;
  font-stretch: 110%;
  font-weight: 640;
}

.path span {
  grid-row: 2;
  color: var(--muted);
  font-size: 15px;
}

.path svg {
  grid-row: 1 / 3;
  grid-column: 2;
  color: var(--faint);
  transition: transform 0.2s var(--ease);
}

.path:hover svg {
  transform: translateX(4px);
}

html[data-audience='owner'] .path.owner,
html[data-audience='developer'] .path.developer {
  box-shadow: 0 1px var(--ember);
  border-color: var(--ember);
}

html[data-audience='owner'] .path.owner svg,
html[data-audience='developer'] .path.developer svg {
  color: var(--ember);
}

.release {
  margin-top: 20px;
}

.demo {
  min-height: 520px;
}

.hint {
  margin-top: 12px;
  color: var(--faint);
  font-size: 14px;
}

/* ---------- Modules ---------- */

.heading p {
  max-width: 36rem;
  margin-top: 12px;
  color: var(--muted);
}

.modules {
  display: grid;
  grid-template-columns: minmax(0, 0.42fr) minmax(0, 1fr);
  gap: 64px;
}

.modules .heading {
  position: sticky;
  top: calc(var(--bar) + 40px);
  align-self: start;
}

.modules .button {
  margin-top: 24px;
}

.modules ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  padding: 0;
  list-style: none;
}

.modules li a {
  display: block;
  height: 100%;
  padding: 16px 20px;
}

.modules li strong {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

.modules li a > span {
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
}

.modules li a:hover strong {
  color: var(--ember);
}

/* ---------- Developers ---------- */

.developers ul {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 32px;
  padding: 0;
  margin-top: 40px;
  list-style: none;
}

.developers ul a {
  display: grid;
  padding-top: 18px;
  border-top: 2px solid var(--line-strong);
  transition: border-color 0.2s;
}

.developers ul a:hover {
  border-color: var(--ember);
}

.developers strong {
  font-size: clamp(38px, 5.4vw, 64px);
  font-stretch: 116%;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
  letter-spacing: -0.03em;
}

.developers a span {
  margin-top: 4px;
  color: var(--muted);
}

/* ---------- Tools ---------- */

.tools ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  padding: 0;
  margin-top: 28px;
  list-style: none;
}

.tools li a {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 20px;
  align-content: end;
  height: 100%;
  min-height: 176px;
  padding: 22px 24px;
}

.tools strong {
  font-size: 21px;
  font-stretch: 110%;
  font-weight: 640;
}

.tools span {
  grid-row: 2;
  max-width: 36ch;
  color: var(--muted);
  line-height: 1.5;
}

.tools svg {
  grid-row: 1 / 3;
  grid-column: 2;
  align-self: end;
  margin-bottom: 3px;
  color: var(--faint);
  transition: transform 0.2s var(--ease);
}

.tools a:hover strong {
  color: var(--ember);
}

.tools a:hover svg {
  color: var(--ember);
  transform: translateX(4px);
}

/* ---------- Rustlas ---------- */

.rust {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 48px;
  align-items: center;
  padding: clamp(28px, 4vw, 52px);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
}

.rust h2 {
  font-size: clamp(23px, 2.6vw, 30px);
}

.rust p {
  margin-top: 10px;
  color: var(--muted);
}

.rust ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px 24px;
  padding: 0;
  list-style: none;
}

.rust a {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.rust a:hover {
  color: var(--ember);
}

.rust strong {
  font-weight: 560;
}

.rust svg {
  flex: none;
  color: var(--faint);
}

@media (max-width: 960px) {
  .hero,
  .modules,
  .rust {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }

  .modules .heading {
    position: static;
  }

  .demo {
    min-height: 0;
  }
}

@media (max-width: 640px) {
  .home {
    padding-inline: 20px;
  }

  .modules ul,
  .tools ul,
  .developers ul {
    grid-template-columns: 1fr;
  }

  .developers ul {
    gap: 24px;
  }

  .tools li a {
    min-height: 132px;
  }
}
</style>
