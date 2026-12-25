<script setup lang="ts">
import { Check, ChevronRight, Crosshair, RotateCcw } from '@lucide/vue'
import { computed, inject, onBeforeUnmount, ref } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { useNow } from '../../control-panel/panel'
import type { MapReport } from '../../server/calls'
import { nameOf, type ServerEntry, useServers } from '../../server/servers'
import { openSteam } from '../../server/steam'
import { editorKey } from '../editor'
import { desktopApp } from '../model/desktop'
import { readableName } from '../model/prefabs'
import type { MapReports } from './reports'

/** What players reported on a server, with a way to where they stood. */
const props = defineProps<{ reports: MapReports }>()
const emit = defineEmits<{ go: [report: MapReport] }>()
const { entry, list, problem, state, open, done } = props.reports
const editor = inject(editorKey)!
/** Servers let nobody in without Steam, and its answer only gets back to a browser. */
const isApp = !!desktopApp()
const PANEL = '/tools/control-panel/'

/** WebRCON only has the console. */
const servers = computed(() => (isApp ? [] : useServers().list.filter((x) => !x.isDemo && x.saved.Bridge)))
const isOnline = computed(() => state.value.status === 'online')
const signIn = computed(() => (state.value.status === 'signin' ? state.value : null))
const showsDone = ref(false)
/** The one that was gone to last. */
const shown = ref<number | null>(null)

let stop: (() => void) | null = null
const isBlocked = ref(false)
function askSteam(server: ServerEntry) {
  stop?.()
  stop = openSteam(signIn.value!.request, (answer) => server.connection?.signIn?.(answer))
  isBlocked.value = !stop
}
onBeforeUnmount(() => stop?.())

const now = useNow(20_000)
const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
function since(time: number) {
  const minutes = Math.floor(Math.max(0, now.value / 1000 - time) / 60)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return ago.format(-minutes, 'minute')
  return minutes < 1440 ? ago.format(-Math.floor(minutes / 60), 'hour') : ago.format(-Math.floor(minutes / 1440), 'day')
}

const isOther = (x: MapReport) => x.mapSize !== editor.document.value?.size

function go(x: MapReport) {
  shown.value = x.id
  emit('go', x)
}
</script>

<template>
  <div class="panel-body">
    <template v-if="!entry">
      <p class="note">Players write <b>/mapreport</b> and what is wrong in the chat of your server. It shows up here, with the place.</p>
      <p v-if="isApp" class="note">Connecting to a server only works in a browser for now. <a href="/tools/map-editor/" target="_blank">Open the Map Editor there</a></p>
      <section v-else>
        <h3>Your servers</h3>
        <div v-for="x in servers" :key="x.key" class="server"><span>{{ nameOf(x) }}</span><button type="button" class="button" :class="{ primary: servers.length === 1 }" @click="reports.connect(x)">Connect</button></div>
        <a :href="`${PANEL}#/add`" target="_blank">Add a server in the Control Panel</a>
      </section>
    </template>
    <template v-else>
      <div class="server"><span><i :class="{ on: isOnline }" />{{ nameOf(entry) }}</span><button type="button" class="link" @click="reports.disconnect()">Change</button></div>
      <template v-if="signIn">
        <p v-if="signIn.reason" class="problem" role="alert">{{ signIn.reason }}</p>
        <p v-else class="note">The server has to know who you are. It asks once for each browser.</p>
        <div v-if="signIn.command" class="command"><code>{{ signIn.command }}</code><CopyButton :text="signIn.command" /></div>
        <p v-if="signIn.newServer" class="note">This browser hasn’t been on this server before. Its ID is <code>{{ signIn.newServer }}</code></p>
        <p v-if="isBlocked" class="problem" role="alert">The browser blocked the window. Allow pop-ups for this site and try again.</p>
        <button type="button" class="button primary" @click="askSteam(entry)">Confirm with Steam</button>
      </template>
      <template v-else-if="state.status === 'failed'">
        <p class="problem" role="alert">{{ state.reason }}</p>
        <div class="row"><button type="button" class="button" @click="entry.connection?.retry()">Try again</button></div>
      </template>
      <p v-else-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-else-if="!isOnline" class="note" role="status">{{ state.status === 'reconnecting' ? 'The connection was lost. Trying again.' : 'Connecting' }}</p>
      <p v-else-if="!list" class="note" role="status">Loading</p>
      <template v-if="list">
        <p v-if="!open.length" class="note">Nothing to look at. Players report with <b>/mapreport</b> in the chat.</p>
        <ul>
          <li v-for="x in open" :key="x.id" :class="{ shown: x.id === shown }">
            <p class="text">{{ x.text }}</p>
            <p v-if="x.prefab" :title="x.prefab">{{ readableName(x.prefab) }}</p>
            <p class="who" :title="new Date(x.time * 1000).toLocaleString()">{{ x.name }}, {{ x.square }}, {{ since(x.time) }}</p>
            <p v-if="isOther(x)" class="who">From a map of another size, {{ x.mapSize.toLocaleString('en-US') }} m</p>
            <div class="row">
              <button type="button" class="button" title="To where they stood, looking the same way" :disabled="isOther(x)" @click="go(x)"><Crosshair /> Go there</button>
              <button type="button" class="button" :disabled="!isOnline" @click="reports.finish(x, true)"><Check /> Done</button>
            </div>
          </li>
        </ul>
        <section v-if="done.length">
          <button type="button" class="fold" :aria-expanded="showsDone" @click="showsDone = !showsDone"><ChevronRight :size="14" /> Done, {{ done.length }}</button>
          <ul v-if="showsDone">
            <li v-for="x in done" :key="x.id">
              <p>{{ x.text }}</p>
              <p class="who">{{ x.name }}, {{ x.square }}. {{ x.doneBy ? `${x.doneBy}, ` : '' }}{{ since(x.doneTime) }}</p>
              <div class="row"><button type="button" class="button" :disabled="!isOnline" @click="reports.finish(x, false)"><RotateCcw /> Open again</button></div>
            </li>
          </ul>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
b {
  color: var(--text);
  font-weight: 560;
}

.server {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 26px;
}

.server span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

i {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 7px;
  background: var(--faint);
}

i.on {
  background: var(--ember);
}

a,
.link {
  color: var(--muted);
  text-decoration: underline;
}

a:hover,
.link:hover {
  color: var(--text);
}

ul {
  margin: 0 -11px;
  padding: 0;
  list-style: none;
}

li {
  display: grid;
  gap: 1px;
  padding: 8px 11px 9px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  line-height: 1.4;
}

.shown {
  box-shadow: inset 2px 0 var(--ember);
}

li p {
  overflow-wrap: anywhere;
}

.text {
  color: var(--text);
}

.who {
  color: var(--faint);
  font-size: 11.5px;
}

li .row {
  margin-top: 5px;
}

.command {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-left: 7px;
  background: var(--well);
}

code {
  overflow-wrap: anywhere;
  font-size: 11.5px;
}

.fold {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--muted);
}

.fold:hover {
  color: var(--text);
}

.fold[aria-expanded='true'] {
  margin-bottom: 6px;
}

.fold[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
</style>
