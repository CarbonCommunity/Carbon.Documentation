<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { computed, ref } from 'vue'
import { findRelease, major, useReleases } from '../lib/releases'
import Rotor from '../shell/Rotor.vue'
import Backdrop from './Backdrop.vue'
import Inside from './Inside.vue'
import Moves from './Moves.vue'

const releases = useReleases()
const stable = computed(() => findRelease(releases.value, 'production_build'))
const edge = computed(() => findRelease(releases.value, 'edge_build'))
const isOut = computed(() => major(stable.value) >= 3)
const stableFerrite = computed(() => findRelease(releases.value, 'production_ferrite_build'))
const turns = ref(0)
const plugin = ref<'carbon' | 'vanilla'>('vanilla')

const owners = [
  { what: 'It starts faster', how: 'Carbon used to wait a fixed second once its hooks were in, and it searched the whole hook list for every hook a plugin asked for. Both are gone.' },
  { what: 'Updates wait for Rust', how: 'Before it installs a new version, Carbon checks which Rust that version needs. If yours is older, it keeps the one you have and says so. If Carbon’s own server is down, it finds updates on GitHub.' },
  { what: 'You can see what changed', how: 'Every build lists the changes since the one before it, on its release page.', link: 'https://github.com/CarbonCommunity/Carbon/releases' },
  { what: 'A new Control Panel', how: 'Rebuilt from zero along with this website. Console, players, plugins, permissions, a map and the profiler, in your browser.', link: '/tools/control-panel/' },
]
const developers = [
  { what: 'One plugin for every edition', how: 'VanillaPlugin has hooks, commands and interfaces without any Oxide. What you build on it runs on all three editions.', link: '/devs/editions' },
  { what: 'Access without a permission system', how: '[Access("name")] asks for a permission where there are permissions, and for a server owner where there are none. Bring your own system and it asks that.', link: '/devs/permissions' },
  { what: 'Packages', how: 'Put a DLL in carbon/managed/packages and it can add plugin types, file formats, hooks and settings. Oxide support is built that way, with nothing a package of yours couldn’t use.', link: '/devs/internals/extension-points' },
  { what: 'One source, two engines', how: 'Rust on Unity and Rust on Ferrite get the same Carbon version, from the same code, with the same list of hooks.', link: '/devs/internals/ferrite' },
]
</script>

<template>
  <div class="three-page">
    <Backdrop />
    <header class="hero band">
      <h1 aria-label="Carbon 3.0">
        <span aria-hidden="true">3</span>
        <button type="button" tabindex="-1" aria-hidden="true" @click="turns++"><Rotor :turns="turns" /></button>
        <span aria-hidden="true">0</span>
      </h1>
      <div>
        <p class="lead">Carbon, taken apart and put back together. Your Oxide plugins keep running. Oxide itself is now a part you can leave out. And Carbon is ready for Rust’s new engine.</p>
        <div class="release">
          <p v-if="isOut"><strong>Out now.</strong> The stable version is {{ stable?.version }}.</p>
          <p v-else><strong>Coming with the Rust update on 7 January 2027.</strong> Until then, {{ edge?.version }} is on the Edge channel if you want to try it on a test server.</p>
          <div class="buttons">
            <a class="button primary" href="/owners/install#download-carbon">{{ isOut ? 'Get Carbon 3.0' : 'Try it on Edge' }}</a>
            <a class="button" href="#what-you-have-to-do">What you have to do</a>
          </div>
        </div>
      </div>
    </header>

    <section class="band split">
      <div>
        <h2>One block became parts</h2>
        <p class="intro">In 2.0, Oxide’s code sat all through Carbon’s. In 3.0 it’s a package on top of a small core. Everything else about 3.0 follows from that.</p>
        <p class="intro">For your plugins it makes no difference. The normal download still has both.</p>
      </div>
      <Inside />
    </section>

    <section class="band better">
      <h2>What gets better</h2>
      <div class="columns">
        <div v-for="group in [{ title: 'On your server', items: owners }, { title: 'In your code', items: developers }]" :key="group.title">
          <h3>{{ group.title }}</h3>
          <dl>
            <div v-for="item in group.items" :key="item.what">
              <dt>
                <a v-if="item.link" :href="item.link">{{ item.what }}</a>
                <template v-else>{{ item.what }}</template>
              </dt>
              <dd>{{ item.how }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>

    <section id="vanilla" class="vanilla">
      <div class="band split">
        <div>
          <h2>Carbon Vanilla</h2>
          <p class="intro">Carbon with nothing of Oxide in it. It compiles plugins, reloads them when you save, runs hooks and commands, and has the admin panel and the modules. That’s the whole framework.</p>
          <dl class="facts">
            <div>
              <dt>Take it if</dt>
              <dd>you write your own plugins, or only run ones made for Vanilla.</dd>
            </div>
            <div>
              <dt>Don’t if</dt>
              <dd>you have even one Oxide plugin. It won’t load.</dd>
            </div>
            <div>
              <dt>Not in it</dt>
              <dd>Permission groups, timers, web requests, translations, config and data files. You bring your own, or use C#’s.</dd>
            </div>
            <div>
              <dt>Fewer hooks</dt>
              <dd>Carbon’s own hooks are there, Oxide’s aren’t. For everything else you patch the game’s method with <a href="/devs/harmony">Harmony</a>.</dd>
            </div>
          </dl>
          <p class="buttons">
            <a class="button" href="/owners/editions">Compare editions</a>
            <a class="button quiet" href="/devs/editions">What replaces Oxide’s helpers</a>
          </p>
        </div>
        <div class="code">
          <div class="segments" role="group" aria-label="The same plugin for">
            <button type="button" :aria-pressed="plugin === 'carbon'" @click="plugin = 'carbon'">CarbonPlugin</button>
            <button type="button" :aria-pressed="plugin === 'vanilla'" @click="plugin = 'vanilla'">VanillaPlugin</button>
          </div>
          <div class="stack">
            <div :class="{ shown: plugin === 'carbon' }"><slot name="carbon" /></div>
            <div :class="{ shown: plugin === 'vanilla' }"><slot name="vanilla" /></div>
          </div>
          <p class="note">The same plugin twice. The marked lines are the difference.</p>
        </div>
      </div>
    </section>

    <section id="ferrite" class="ferrite">
      <div class="band">
        <div class="split">
          <h2>Meet Ferrite, Rust’s new engine</h2>
          <div>
            <p class="intro">Facepunch is moving Rust from Unity to an engine they built themselves, only for Rust. They call it the Rust Engine. Modders know it as Ferrite. The server came first and has been on Steam’s <code>new-engine</code> branch since December 2026.</p>
            <p class="intro">After running it on some of their busy official servers, Facepunch calls the new server “quite literally an order of magnitude faster than the old one”. <a href="https://rust.facepunch.com/news/skin-deep" target="_blank" rel="noopener">Read their post <ArrowUpRight :size="15" /></a></p>
          </div>
        </div>

        <table>
          <thead>
            <tr><th><span class="sr-only">What</span></th><th>Rust on Unity</th><th>Rust on Ferrite</th></tr>
          </thead>
          <tbody>
            <tr><th>Runs on</th><td>Unity and Mono</td><td>Facepunch’s engine and .NET 11</td></tr>
            <tr><th>Your plugins</th><td>As always</td><td>Most run from the same file, unchanged</td></tr>
            <tr><th>Reloading a plugin</th><td>The old version stays in memory until a restart</td><td>The old version is really removed</td></tr>
            <tr><th>Hooks</th><td>All of them</td><td>The same list, without the few that have no safe place in the new code</td></tr>
            <tr><th>Taking Carbon off</th><td>Delete its files</td><td>Delete <code>carbon</code> and <code>preload/Carbon.Ferrite.dll</code></td></tr>
          </tbody>
        </table>

        <div class="split try">
          <div>
            <h3>Do you need it?</h3>
            <p>Not today. If you don’t know which one you have, you have Unity, and Carbon’s normal download is right.<template v-if="!stableFerrite"> The Ferrite builds are for test servers for now.</template></p>
          </div>
          <div>
            <h3>Try it</h3>
            <p>Get the server from one of Rust’s <code>new-engine</code> branches, unpack a Carbon archive that ends in <code>.Ferrite</code> into it, and start <code>RustDedicated</code> as usual. The branch and the Carbon release have to match.</p>
            <a class="button" href="/devs/internals/ferrite">Which release for which branch</a>
          </div>
        </div>
      </div>
    </section>

    <section id="what-you-have-to-do" class="band">
      <h2>What you have to do</h2>
      <Moves />
    </section>
  </div>
</template>

<style scoped>
.three-page {
  position: relative;
  isolation: isolate;
  display: grid;
  gap: clamp(88px, 11vw, 168px);
  padding-bottom: 24px;
}

.band {
  width: 100%;
  max-width: var(--page);
  margin: 0 auto;
  padding-inline: 24px;
}

h2 {
  font-size: clamp(32px, 4.4vw, 56px);
  font-stretch: 116%;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.032em;
}

.intro {
  max-width: 38rem;
  margin-top: 20px;
  color: var(--muted);
  font-size: 18px;
  line-height: 1.6;
}

.split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 72px;
  align-items: center;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

/* ---------- Hero ---------- */

.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 72px;
  align-items: center;
  padding-top: clamp(40px, 6vw, 96px);
}

h1 {
  display: flex;
  align-items: flex-end;
  gap: 0.05em;
  margin-left: -0.05em;
  font-size: clamp(130px, 19vw, 310px);
  font-stretch: 125%;
  font-weight: 760;
  line-height: 0.76;
  letter-spacing: -0.05em;
}

h1 span {
  padding-bottom: 0.03em;
}

h1 button {
  width: 0.27em;
  margin: 0 0.01em 0.045em 0.03em;
  color: var(--ember);
  line-height: 0;
  cursor: pointer;
}

h1 button :deep(svg) {
  width: 100%;
  height: auto;
}

.lead {
  font-size: clamp(20px, 1.9vw, 26px);
  font-weight: 480;
  line-height: 1.45;
}

.release p {
  margin-top: 24px;
  max-width: 34rem;
  color: #cdc6bc;
  font-size: 17px;
  line-height: 1.6;
}

.release strong {
  color: var(--text);
  font-weight: 600;
}

.release .buttons {
  margin-top: 22px;
}

/* ---------- Better ---------- */

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 72px;
  margin-top: 48px;
}

.columns h3 {
  padding-bottom: 14px;
  border-bottom: 2px solid var(--ember);
  font-size: 18px;
  font-weight: 600;
}

.columns dl > div {
  padding: 22px 0;
  border-bottom: 1px solid var(--line);
}

.columns dt {
  font-size: 21px;
  font-stretch: 110%;
  font-weight: 640;
  line-height: 1.3;
}

.columns dt a {
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-decoration-thickness: 1px;
  text-underline-offset: 5px;
}

.columns dt a:hover {
  color: var(--ember);
}

.columns dd {
  max-width: 38rem;
  margin: 8px 0 0;
  color: var(--muted);
  line-height: 1.6;
}

/* ---------- Vanilla ---------- */

.vanilla {
  scroll-margin-top: var(--bar);
  padding-block: clamp(56px, 7vw, 104px);
  background: var(--bg-sunken);
}

.vanilla h2 {
  color: var(--edition-vanilla);
}

.vanilla .split {
  align-items: start;
}

.facts {
  margin: 32px 0 28px;
  border-top: 1px solid var(--line-strong);
}

.facts > div {
  display: grid;
  grid-template-columns: 8rem minmax(0, 1fr);
  gap: 20px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}

.facts dt {
  font-weight: 600;
}

.facts dd {
  margin: 0;
  color: var(--muted);
  line-height: 1.6;
}

.facts a {
  color: var(--text);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.stack {
  display: grid;
  margin-top: 14px;
}

.stack > div {
  grid-area: 1 / 1;
  min-width: 0;
  visibility: hidden;
}

.stack > .shown {
  visibility: visible;
}

.stack :deep(div[class*='language-']) {
  height: 100%;
  margin: 0;
  background: var(--surface);
}

.stack :deep(span.lang) {
  display: none;
}

.stack :deep(.highlighted) {
  background: rgb(230 211 168 / 0.1);
  box-shadow: inset 3px 0 var(--edition-vanilla);
}

.note {
  margin-top: 12px;
  color: var(--faint);
  font-size: 14px;
}

/* ---------- Ferrite: the one light part of the site ---------- */

.ferrite {
  --muted: #55504a;
  --line: #d2ccc2;
  --line-strong: #b0a99e;
  scroll-margin-top: var(--bar);
  margin-top: calc(clamp(88px, 11vw, 168px) * -1);
  padding-block: clamp(56px, 7vw, 104px);
  background: #ece8e2;
  color: #1a1917;
}

.ferrite h2 {
  align-self: start;
  max-width: 16ch;
}

.ferrite .intro:first-child {
  margin-top: 0;
}

.ferrite .intro a {
  color: #1a1917;
  font-weight: 560;
  text-decoration: underline;
  text-decoration-color: var(--ember-deep);
  text-underline-offset: 4px;
}

.ferrite svg {
  display: inline;
  vertical-align: -2px;
}

.ferrite code {
  padding: 1px 5px;
  border-radius: var(--radius);
  background: #dcd6cc;
  color: inherit;
  font-size: 0.88em;
}

table {
  width: 100%;
  margin-top: 64px;
  border-collapse: collapse;
  line-height: 1.5;
  text-align: left;
}

thead th {
  padding: 0 20px 14px 0;
  border-bottom: 2px solid #1a1917;
  font-size: 19px;
  font-stretch: 110%;
  font-weight: 660;
}

tbody th,
td {
  padding: 16px 20px 16px 0;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}

tbody th {
  width: 22%;
  font-weight: 600;
}

td {
  width: 39%;
  color: var(--muted);
}

td:last-child {
  color: inherit;
}

.try {
  align-items: start;
  margin-top: 56px;
}

.try h3 {
  font-size: 23px;
  font-stretch: 110%;
  font-weight: 660;
}

.try p {
  max-width: 38rem;
  margin-top: 10px;
  color: var(--muted);
  line-height: 1.65;
}

.ferrite .button {
  margin-top: 20px;
  border-color: #1a1917;
  background: #1a1917;
  color: #ece8e2;
}

#what-you-have-to-do {
  scroll-margin-top: calc(var(--bar) + 32px);
}

@media (max-width: 960px) {
  .hero,
  .split,
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }
}

@media (max-width: 640px) {
  .band {
    padding-inline: 20px;
  }

  .facts > div {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }

  /* Each row becomes a small block with the column names in it. */
  thead {
    display: none;
  }

  tbody th,
  td {
    display: block;
    width: auto;
    padding: 0;
    border: 0;
  }

  tbody tr {
    display: grid;
    gap: 6px;
    padding: 18px 0;
    border-bottom: 1px solid var(--line);
  }

  td::before {
    font-weight: 600;
  }

  td:nth-of-type(1)::before {
    content: 'Unity: ';
  }

  td:nth-of-type(2)::before {
    content: 'Ferrite: ';
  }
}
</style>
