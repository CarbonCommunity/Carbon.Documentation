<script setup lang="ts">
import { MonitorPlay, RefreshCw } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { nameOf, stateOf } from '../../server/servers'
import { onWindow } from '../state/browser'
import { showPane } from '../state/dock'
import { connect, isLoadingPlayers, isPreviewing, loadPlayers, permissions, playerId, playerList, playersError, savedServers, selectPlayer, selectTarget, startPreview, stopPreview, target, targets } from '../state/preview'

const root = ref<HTMLElement | null>(null)
const isOpen = ref(false)

const servers = computed(() => savedServers.value.map((entry) => ({ entry, status: stateOf(entry).status })))
const canStart = computed(() => !!target.value && !!playerId.value && permissions.value?.draw_ui !== false)

const STATUS = { idle: 'not connected', connecting: 'connecting', online: '', reconnecting: 'connecting again', failed: 'couldn’t connect', signin: 'not signed in' }

function pickServer(e: Event) {
  const key = (e.target as HTMLSelectElement).value
  selectTarget(targets.value.find((x) => String(x.key) === key) ?? null)
}

function toggle() {
  isOpen.value = !isOpen.value
  if (isOpen.value && target.value) void loadPlayers()
}

function openLog() {
  showPane('debug')
  isOpen.value = false
}

onWindow('pointerdown', (e) => !root.value?.contains(e.target as Node) && (isOpen.value = false), true)
watch(targets, ([first, ...others]) => first && !others.length && !target.value && selectTarget(first), { immediate: true })
</script>

<template>
  <div ref="root" class="live" @keydown.esc="isOpen = false">
    <button type="button" class="button small" :class="{ on: isPreviewing }" aria-haspopup="dialog" :aria-expanded="isOpen" @click="toggle"><MonitorPlay :size="15" /><span class="wide">{{ isPreviewing ? 'Showing in game' : 'Try in game' }}</span></button>
    <div v-if="isOpen" class="panel" role="dialog" aria-label="Try in game">
      <p>Shows the layout to one player on your server and follows every change. The code isn’t needed for it.</p>

      <template v-if="!servers.length">
        <p>It goes through a server from the Control Panel, and there is none yet.</p>
        <a class="button small" href="/tools/control-panel/">Add a server</a>
      </template>

      <template v-else>
        <label v-if="targets.length">
          Server
          <select class="field" :value="target?.key ?? ''" @change="pickServer">
            <option value="" disabled>Pick a server</option>
            <option v-for="x in targets" :key="x.key" :value="x.key">{{ nameOf(x) }}</option>
          </select>
        </label>
        <ul v-if="servers.some((x) => x.status !== 'online')">
          <li v-for="{ entry, status } in servers.filter((x) => x.status !== 'online')" :key="entry.key">
            <span>{{ nameOf(entry) }}<small>{{ STATUS[status] }}</small></span>
            <a v-if="status === 'signin'" class="button small" href="/tools/control-panel/">Sign in</a>
            <button v-else-if="status === 'idle' || status === 'failed'" type="button" class="button small" @click="connect(entry)">Connect</button>
          </li>
        </ul>

        <template v-if="target">
          <div class="player">
            <label>
              Player
              <select class="field" :value="playerId" :disabled="!playerList.length" @change="selectPlayer(($event.target as HTMLSelectElement).value)">
                <option v-if="!playerList.length" value="">{{ isLoadingPlayers ? 'Loading…' : 'Nobody is on the server' }}</option>
                <option v-for="x in playerList" :key="x.steamId" :value="x.steamId">{{ x.name }}</option>
              </select>
            </label>
            <button type="button" class="button small quiet" aria-label="Load the players again" title="Load the players again" @click="loadPlayers"><RefreshCw :size="15" /></button>
          </div>
          <p v-if="permissions?.players_view === false" class="warning">Your account on this server isn’t allowed to see players. It needs <code>players_view</code>.</p>
          <p v-else-if="playersError" class="warning" role="alert">{{ playersError }}</p>
          <p v-if="permissions?.draw_ui === false" class="warning">Your account on this server isn’t allowed to draw interfaces. It needs <code>draw_ui</code>.</p>
          <p v-if="target.isDemo" class="warning">This is the demo server. It takes the calls, but there is no game to see them in. The log shows what is sent.</p>
          <div class="actions">
            <button v-if="!isPreviewing" type="button" class="button small primary" :disabled="!canStart" @click="startPreview">Show it</button>
            <button v-else type="button" class="button small" @click="stopPreview">Take it away</button>
            <button type="button" class="button small quiet" @click="openLog">Open the log</button>
          </div>
        </template>
        <a class="manage" href="/tools/control-panel/">Manage servers in the Control Panel</a>
      </template>
    </div>
  </div>
</template>

<style scoped>
.live {
  position: relative;
}

.on {
  border-color: var(--ember-line);
  color: var(--ember);
}

.panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 50;
  display: grid;
  gap: 13px;
  width: min(340px, calc(100vw - 24px));
  padding: 16px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: 0 12px 34px rgb(0 0 0 / 0.5);
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
}

label {
  display: grid;
  gap: 5px;
  color: var(--text);
  font-weight: 560;
}

.field {
  min-height: 34px;
  padding: 4px 8px;
  font-size: 14px;
  font-weight: 400;
}

.panel > a.button {
  justify-self: start;
}

ul {
  display: grid;
  gap: 8px;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--text);
}

small {
  display: block;
  color: var(--faint);
  font-size: 12.5px;
}

.player {
  display: flex;
  align-items: end;
  gap: 6px;
}

.player label {
  flex: 1;
  min-width: 0;
}

.warning {
  color: var(--warn);
}

.actions {
  display: flex;
  gap: 8px;
}

.manage {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.manage:hover {
  color: var(--text);
}

@media (max-width: 1100px) {
  .wide {
    display: none;
  }
}
</style>
