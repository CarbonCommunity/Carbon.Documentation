<script setup lang="ts">
import { ArrowUpDown, Cable, Check, ChevronDown, ChevronUp, Download, Plus, Terminal, Upload } from '@lucide/vue'
import { computed, ref } from 'vue'
import { isOnline, isSlow, nameOf, stateOf, useServers, type ServerEntry } from '../server/servers'
import { desktopApp } from '../map-editor/model/desktop'
import RunEverywhere from './RunEverywhere.vue'
import TransferServers from './TransferServers.vue'
import { number, plural } from './format'
import { hashOf, slugOf } from './route'
import { factsOf, factsOnline } from './server-text'
import { sessionOf } from './session'

const { list, connect, disconnect, move, remove } = useServers()
const dialog = ref<'run' | 'import' | 'export' | null>(null)
/** The arrows take the place of the other buttons, so they aren't in the way the rest of the time. */
const isSorting = ref(false)

const saved = computed(() => list.filter((x) => !x.isDemo))
const onlineCount = computed(() => list.filter(isOnline).length)
const infoOf = (entry: ServerEntry) => (isOnline(entry) && !isBooting(entry) ? sessionOf(entry)?.data.info : null)
const isBooting = (entry: ServerEntry) => isOnline(entry) && (sessionOf(entry)?.isBooting ?? false)

const STATUS = {
  idle: ['Not connected', ''],
  connecting: ['Connecting', 'warn'],
  online: ['Online', 'good'],
  reconnecting: ['Reconnecting', 'warn'],
  failed: ['Couldn’t connect', 'bad'],
  signin: ['Not signed in', 'warn'],
  booting: ['Starting', 'warn'],
  slow: ['Slow connectivity', 'warn'],
} as const
/** Why it isn't connected, when that is more than someone's choice. */
const reasonOf = (entry: ServerEntry) => {
  const state = stateOf(entry)
  return state.status === 'failed' ? state.reason : ''
}
const statusOf = (entry: ServerEntry) => STATUS[isSlow(entry) ? 'slow' : isBooting(entry) ? 'booting' : stateOf(entry).status]
</script>

<template>
  <div class="page">
    <header>
      <div>
        <h1>Control Panel</h1>
        <p v-if="list.length" class="count numbers">{{ plural(list.length, 'server') }}, {{ onlineCount }} online</p>
      </div>
      <a class="button primary" :href="hashOf('add')" target="_self"><Plus :size="16" /> Add a server</a>
    </header>

    <div v-if="list.length === 0" class="first">
      <p>Run your Rust server from here: read its console, manage players, plugins and permissions, and watch the map. {{ desktopApp() ? 'The app connects straight to the server.' : 'Your browser connects straight to the server, so there’s nothing to install.' }} You sign in with Steam.</p>
      <p>No server at hand? The demo has one made up in your browser, and every button works on it.</p>
      <div class="actions">
        <a class="button" :href="hashOf('demo', 'overview')" target="_self">Look around with a demo server</a>
        <button type="button" class="button quiet" @click="dialog = 'import'"><Upload :size="16" /> Import servers</button>
      </div>
    </div>

    <template v-else>
      <ul>
        <li v-for="(entry, i) in list" :key="entry.key" :class="statusOf(entry)[1]">
          <div class="about">
            <a class="name ellipsis" :href="hashOf(slugOf(entry, list))" target="_self">{{ nameOf(entry) }}</a>
            <p class="facts">
              <b class="status">{{ statusOf(entry)[0] }}</b>
              <span class="kind" :class="{ bridge: entry.saved.Bridge }" :title="entry.saved.Bridge ? 'Everything the panel can do' : 'Only the console, chat and players'"><component :is="entry.saved.Bridge ? Cable : Terminal" :size="14" aria-hidden="true" />{{ entry.saved.Bridge ? 'Bridge' : 'WebRCON' }}</span>
              <span class="where">{{ infoOf(entry) ? factsOnline(entry, infoOf(entry)!.map) : factsOf(entry) }}</span>
            </p>
            <p v-if="reasonOf(entry)" class="reason">{{ reasonOf(entry) }}</p>
          </div>
          <p v-if="infoOf(entry)" class="live numbers">
            <span><b>{{ number(infoOf(entry)!.players) }}</b> / {{ number(infoOf(entry)!.maxPlayers) }} players</span>
            <span><b>{{ Math.round(infoOf(entry)!.framerate) }}</b> FPS</span>
          </p>
          <div class="tools">
            <template v-if="isSorting">
              <button type="button" class="move" :disabled="i === 0" :aria-label="`Move ${nameOf(entry)} up`" title="Move up" @click="move(entry, -1)"><ChevronUp :size="20" /></button>
              <button type="button" class="move" :disabled="i === list.length - 1" :aria-label="`Move ${nameOf(entry)} down`" title="Move down" @click="move(entry, 1)"><ChevronDown :size="20" /></button>
            </template>
            <a v-else-if="stateOf(entry).status === 'signin'" class="button small" :href="hashOf(slugOf(entry, list))" target="_self">Sign in</a>
            <button v-else-if="entry.connection && stateOf(entry).status !== 'failed'" type="button" class="button small quiet" @click="entry.isDemo ? remove(entry) : disconnect(entry)">{{ entry.isDemo ? 'Leave' : isOnline(entry) ? 'Disconnect' : 'Stop' }}</button>
            <button v-else-if="!entry.isDemo" type="button" class="button small" @click="connect(entry)">{{ entry.connection ? 'Try again' : 'Connect' }}</button>
          </div>
        </li>
      </ul>
      <div class="actions">
        <button type="button" class="button small" :disabled="onlineCount === 0" :title="onlineCount === 0 ? 'Connect to a server first' : undefined" @click="dialog = 'run'"><Terminal :size="15" /> Run on several servers</button>
        <button type="button" class="button small quiet" @click="dialog = 'import'"><Upload :size="15" /> Import</button>
        <button v-if="saved.length" type="button" class="button small quiet" @click="dialog = 'export'"><Download :size="15" /> Export</button>
        <button v-if="list.length > 1" type="button" class="button small quiet" :aria-pressed="isSorting" @click="isSorting = !isSorting"><component :is="isSorting ? Check : ArrowUpDown" :size="15" /> {{ isSorting ? 'Done' : 'Reorder' }}</button>
        <a v-if="saved.length === list.length" class="button small quiet" :href="hashOf('demo', 'overview')" target="_self">Demo server</a>
      </div>
    </template>

    <p class="foot">New to this? <a class="link" href="/owners/web-panel">How to set up the panel and give your team accounts</a>.</p>

    <RunEverywhere v-if="dialog === 'run'" @close="dialog = null" />
    <TransferServers v-if="dialog === 'import' || dialog === 'export'" :is-import="dialog === 'import'" @close="dialog = null" />
  </div>
</template>

<style scoped>
.page {
  max-width: 940px;
  margin: 0 auto;
  padding: 24px 12px 40px;
}

header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

h1 {
  font-size: 22px;
}

.first {
  max-width: 60ch;
  margin-top: 12px;
  color: var(--muted);
  font-size: 14px;
}

.first p + p {
  margin-top: 8px;
}

.count {
  margin-top: 4px;
  color: var(--muted);
  font-size: 13px;
}

ul {
  display: grid;
  gap: 6px;
  margin-top: 16px;
  padding: 0;
  list-style: none;
}

/* The edge has the color of its status. */
li {
  --status: var(--line-strong);

  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(104px, auto);
  align-items: center;
  gap: 4px 16px;
  min-height: 50px;
  padding: 7px 8px 7px 12px;
  background: var(--surface);
  box-shadow: inset 3px 0 var(--status);
  transition: background 0.12s;
}

li:hover {
  background: var(--raised);
}

.good {
  --status: var(--good);
}

.warn {
  --status: var(--warn);
}

.bad {
  --status: var(--bad);
}

.about {
  min-width: 0;
}

.name {
  display: block;
  font-size: 14px;
  font-weight: 620;
  line-height: 1.4;
}

/* All of the row opens the server, apart from its buttons. */
.name::after {
  position: absolute;
  inset: 0;
  content: '';
}

.name:focus-visible {
  outline: none;
}

.name:focus-visible::after {
  outline: 2px solid var(--ember);
  outline-offset: -2px;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 10px;
  color: var(--muted);
  font-size: 12.5px;
}

.status {
  color: var(--status);
  font-weight: 580;
}

li:not(.good, .warn, .bad) .status {
  color: var(--muted);
}

.kind {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

/* The one to have, so it stands out from WebRCON. */
.kind.bridge svg {
  color: var(--ember);
}

.where {
  min-width: 0;
  overflow-wrap: anywhere;
}

.reason {
  margin-top: 4px;
  color: var(--text);
  font-size: 12.5px;
  line-height: 1.45;
}

.live {
  display: flex;
  gap: 12px;
  color: var(--muted);
  font-size: 13px;
  white-space: nowrap;
}

.live b {
  color: var(--text);
}

.tools {
  position: relative;
  grid-column: 3;
  display: flex;
  justify-content: flex-end;
}

.move {
  display: grid;
  place-items: center;
  width: 44px;
  height: 40px;
  color: var(--muted);
}

.move:hover:not(:disabled) {
  background: var(--line-strong);
  color: var(--text);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}

.foot {
  margin-top: 20px;
  color: var(--muted);
}

@media (max-width: 760px) {
  .page {
    padding: 20px 12px 48px;
  }

  h1 {
    font-size: 26px;
  }

  ul {
    margin-top: 18px;
  }

  li {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 10px;
    padding: 11px 10px 11px 16px;
  }

  .tools {
    grid-area: 1 / 2 / 3 / 3;
  }

  .live {
    grid-area: 2 / 1;
    font-size: 13.5px;
  }
}
</style>
