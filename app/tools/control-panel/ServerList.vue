<script setup lang="ts">
import { Cable, ChevronDown, ChevronUp, Download, Plus, Terminal, Upload } from '@lucide/vue'
import { computed, ref } from 'vue'
import { isOnline, isSlow, nameOf, stateOf, useServers, type ServerEntry } from '../server/servers'
import RunEverywhere from './RunEverywhere.vue'
import TransferServers from './TransferServers.vue'
import { number } from './format'
import { hashOf, slugOf } from './route'
import { factsOf, factsOnline } from './server-text'
import { sessionOf } from './session'

const { list, connect, disconnect, move, remove } = useServers()
const dialog = ref<'run' | 'import' | 'export' | null>(null)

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
const statusOf = (entry: ServerEntry) => STATUS[isSlow(entry) ? 'slow' : isBooting(entry) ? 'booting' : stateOf(entry).status]
</script>

<template>
  <div class="page">
    <header>
      <h1>Control Panel</h1>
      <a class="button primary" :href="hashOf('add')" target="_self"><Plus :size="16" /> Add a server</a>
    </header>

    <div v-if="list.length === 0" class="first">
      <p>Run your Rust server from here: read its console, manage players, plugins and permissions, and watch the map. Your browser connects straight to the server, so there’s nothing to install. You sign in with Steam.</p>
      <p>No server at hand? The demo has one made up in your browser, and every button works on it.</p>
      <div class="actions">
        <a class="button" :href="hashOf('demo', 'overview')" target="_self">Look around with a demo server</a>
        <button type="button" class="button quiet" @click="dialog = 'import'"><Upload :size="16" /> Import servers</button>
      </div>
    </div>

    <template v-else>
      <ul>
        <li v-for="(entry, i) in list" :key="entry.key">
          <a class="name" :href="hashOf(slugOf(entry, list))" target="_self">
            <b class="ellipsis">{{ nameOf(entry) }}</b>
            <span class="how">
              <span v-if="entry.saved.Bridge" class="kind bridge" title="Everything the panel can do"><Cable :size="13" aria-hidden="true" />Bridge</span>
              <span v-else class="kind" title="Only the console, chat and players"><Terminal :size="13" aria-hidden="true" />WebRCON</span>
              <small class="ellipsis">{{ infoOf(entry) ? factsOnline(entry, infoOf(entry)!.map) : factsOf(entry) }}</small>
            </span>
          </a>
          <span v-if="infoOf(entry)" class="live numbers"
            ><span
              ><b>{{ number(infoOf(entry)!.players) }}</b> / {{ number(infoOf(entry)!.maxPlayers) }} players</span
            ><span
              ><b>{{ Math.round(infoOf(entry)!.framerate) }}</b> FPS</span
            ></span
          >
          <span class="tag" :class="statusOf(entry)[1]">{{ statusOf(entry)[0] }}</span>
          <span class="tools">
            <a v-if="stateOf(entry).status === 'signin'" class="button small" :href="hashOf(slugOf(entry, list))" target="_self">Sign in</a>
            <button v-else-if="entry.connection && stateOf(entry).status !== 'failed'" type="button" class="button small" @click="entry.isDemo ? remove(entry) : disconnect(entry)">{{ entry.isDemo ? 'Leave demo' : 'Disconnect' }}</button>
            <button v-else-if="!entry.isDemo" type="button" class="button small" @click="connect(entry)">Connect</button>
            <template v-if="!entry.isDemo && saved.length > 1">
              <button type="button" class="move" :disabled="i === 0" :aria-label="`Move ${nameOf(entry)} up`" title="Move up" @click="move(entry, -1)"><ChevronUp :size="16" /></button>
              <button type="button" class="move" :disabled="i === list.length - 1" :aria-label="`Move ${nameOf(entry)} down`" title="Move down" @click="move(entry, 1)"><ChevronDown :size="16" /></button>
            </template>
          </span>
        </li>
      </ul>
      <div class="actions">
        <button type="button" class="button small" :disabled="onlineCount === 0" :title="onlineCount === 0 ? 'Connect to a server first' : undefined" @click="dialog = 'run'"><Terminal :size="15" /> Run on several servers</button>
        <button type="button" class="button small quiet" @click="dialog = 'import'"><Upload :size="15" /> Import</button>
        <button v-if="saved.length" type="button" class="button small quiet" @click="dialog = 'export'"><Download :size="15" /> Export</button>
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
  padding: 40px 20px 64px;
}

header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

h1 {
  font-size: 30px;
}

.first {
  max-width: 60ch;
  margin-top: 16px;
  color: var(--muted);
  font-size: 16.5px;
}

.first p + p {
  margin-top: 12px;
}

ul {
  margin-top: 24px;
  padding: 0;
  border-top: 1px solid var(--line);
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 128px 190px;
  align-items: center;
  gap: 20px;
  min-height: 64px;
  border-bottom: 1px solid var(--line);
}

.name {
  padding: 10px 0;
}

.name b,
.name small {
  display: block;
}

.name b {
  font-size: 16.5px;
  font-weight: 600;
}

.name:hover b {
  color: var(--ember-hover);
}

.name small {
  color: var(--faint);
  font-size: 13.5px;
}

.how {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 3px;
}

.kind {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 1px 6px;
  border-radius: var(--radius);
  background: var(--raised);
  color: var(--muted);
  font-size: 12px;
  font-weight: 540;
}

.kind svg {
  flex: none;
}

/* The one to have, so it stands out from WebRCON. */
.kind.bridge {
  background: color-mix(in srgb, var(--ember) 18%, transparent);
  box-shadow: inset 0 0 0 1px var(--ember-line);
  color: var(--text);
  font-weight: 600;
}

.kind.bridge svg {
  color: var(--ember);
}

.live {
  display: flex;
  gap: 18px;
  color: var(--muted);
  font-size: 14px;
}

.live b {
  color: var(--text);
}

.tag {
  grid-column: 3;
  justify-self: start;
}

.tools {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 2px;
}

.move {
  display: grid;
  place-items: center;
  width: 30px;
  height: 32px;
  border-radius: var(--radius);
  color: var(--faint);
}

.move:hover:not(:disabled) {
  background: var(--raised);
  color: var(--text);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 20px;
}

.foot {
  margin-top: 32px;
  color: var(--muted);
}

@media (max-width: 760px) {
  .page {
    padding-top: 24px;
  }

  li {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 12px;
    padding: 12px 0;
  }

  .name {
    padding: 0;
  }

  .how {
    flex-wrap: wrap;
    gap: 2px 8px;
  }

  .tag {
    grid-area: 1 / 2;
    justify-self: end;
  }

  .live {
    grid-area: 2 / 1;
    font-size: 13.5px;
  }

  .tools {
    grid-area: 2 / 2;
  }
}
</style>
