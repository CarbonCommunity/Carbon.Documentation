<script setup lang="ts">
import { Download, Footprints, Keyboard, MapPin, Maximize, Minimize, RotateCw, Shirt, SlidersHorizontal, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { ServerConnection } from '../../server/types'
import { giveKeysBack, takeKeys } from './browser-keys'
import { loadCamera, saveCamera, worldKey } from './camera-memory'
import ClothingPanel from './ClothingPanel.vue'
import Compass from './Compass.vue'
import GameFiles from './GameFiles.vue'
import HeadingStrip from './HeadingStrip.vue'
import LoadSteps, { type LoadStep } from './LoadSteps.vue'
import MapKeys from './MapKeys.vue'
import MonumentList from './MonumentList.vue'
import ViewSettings from './ViewSettings.vue'
import MapNote from './MapNote.vue'
import WalkSight from './WalkSight.vue'
import { useBundles } from './use-bundles'
import type { FrameStats, MapScene } from './render/map-scene'
import type { MapTools, Spot } from './render/map-tools'
import type { PlayerState } from './render/player'
import { closeMemory, openMemory } from './render/memory-budget'
import { outfit } from './outfit'
import { loadSettings, saveSettings, viewerSettings, walkSettings } from './settings'
import type { Monument } from './world/map-data'
import { formatHour, gridSquare } from './world/places'
import { useWorld, type MapPermissions } from './world/use-world'

const props = defineProps<{ connection: ServerConnection; permissions?: MapPermissions }>()

const PLUGIN_URL = '/plugins/WebPanelMap.cs'
/** How far from a monument the camera stops, in metres. */
const MONUMENT_DISTANCE = 220
const HISTORY = 40

const root = useTemplateRef('root')
const canvas = useTemplateRef('canvas')
const scene = shallowRef<MapScene | null>(null)
const settings = loadSettings()

const session = useWorld(() => props.connection, () => props.permissions, scene, settings)
const { world, step, error, hasWholeMap, isOutdated, isOnline, isAllowed, serverHour, hour, load } = session
const bundles = useBundles(() => props.connection, session, scene, settings)
const { step: bundleStep, progress } = bundles

// ---------- Drawing ----------

const graphics = ref<'starting' | 'ready' | 'missing' | 'lost'>('starting')
const stats = shallowRef<FrameStats | null>(null)
const history: FrameStats[] = []
const isWalking = ref(false)
const isNoclip = ref(false)
const player = ref<PlayerState>('none')
/** What E does while walking. */
const prompt = ref('')
const spot = shallowRef<Spot | null>(null)
const compass = useTemplateRef('compass')
const mapNote = useTemplateRef('mapNote')
const strip = useTemplateRef('strip')
/** Not deep: it holds a whole 3D scene. */
let tools: MapTools | null = null
let isGone = false

function hasWebGl() {
  const context = document.createElement('canvas').getContext('webgl2')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return context !== null
}

async function draw() {
  graphics.value = 'starting'
  if (!hasWebGl()) {
    graphics.value = 'missing'
    return
  }
  const [{ MapScene }, { MapTools }] = await Promise.all([import('./render/map-scene'), import('./render/map-tools')])
  if (isGone || !canvas.value) return
  try {
    const drawn = new MapScene(canvas.value, viewerSettings(settings), openMemory())
    drawn.setMarkersEnabled(settings.labels)
    drawn.onWalkChange = (walking) => (isWalking.value = walking)
    drawn.onNoclipChange = (isOn) => (isNoclip.value = isOn)
    drawn.player.onState = (state) => (player.value = state)
    // Before there is a world, as it draws on its ground.
    tools = new MapTools(drawn, {
      onTurn: (heading, pitch) => {
        compass.value?.turn(heading, pitch)
        strip.value?.turn(heading)
      },
      onAim: (text) => (prompt.value = text),
      onSpot: (at) => (spot.value = at),
    })
    tools.navigation.onPace = (pace) => mapNote.value?.show(`Flying speed ${Math.round(pace * 100)}%`)
    tools.setSettings({ ...settings })
    drawn.onContextLost = () => {
      stop(true)
      graphics.value = 'lost'
    }
    scene.value = drawn
    graphics.value = 'ready'
  } catch {
    closeMemory()
    graphics.value = 'missing'
  }
}

function stop(ranOut = false) {
  const drawn = scene.value
  if (drawn) closeMemory(ranOut)
  keepCamera()
  tools?.dispose()
  tools = null
  scene.value = null
  shown = ''
  spot.value = null
  isWalking.value = isNoclip.value = false
  drawn?.dispose()
}

const statsTimer = setInterval(() => {
  const latest = scene.value?.stats
  if (!latest || latest === stats.value) return
  stats.value = latest
  history.push(latest)
  if (history.length > HISTORY) history.shift()
  keepCamera()
}, 250)

watch(
  () => viewerSettings(settings),
  (view) => scene.value?.setSettings(view)
)
watch([scene, () => walkSettings(settings)], ([drawn, walking]) => drawn?.setWalkSettings(walking))
watch(
  () => settings.labels,
  (labels) => scene.value?.setMarkersEnabled(labels)
)
watch(
  () => [settings.grid, settings.contours, settings.zones],
  () => tools?.setSettings({ ...settings })
)
watch(settings, saveSettings)
watch(
  [scene, outfit],
  () => {
    scene.value?.player.wear(outfit.worn)
    scene.value?.player.keep(outfit.isKept)
  },
  { flush: 'sync' }
)

/** The world the camera is on. */
let shown = ''
let kept = ''

/** So a reload, or a look at the flat map, doesn't start over from far away. */
function keepCamera() {
  if (!tools || !shown) return
  const { pose } = tools.navigation
  const now = JSON.stringify(pose)
  if (now === kept) return
  kept = now
  saveCamera(shown, pose)
}

watch(world, (info) => {
  // The scene stays as it is until the next world is there.
  if (!info || !tools) return void (shown = '')
  tools.setSize(info.size)
  const key = worldKey(info)
  if (key === shown) return
  shown = key
  const pose = isWalking.value ? null : loadCamera(key)
  if (pose) tools.navigation.pose = pose
}, { flush: 'sync' })

// ---------- Panels ----------

type Side = 'clothes' | 'view' | 'keys'
const panels = reactive({ places: false, side: null as Side | null })
const isNoticeClosed = ref(false)

const isNarrow = () => (root.value?.clientWidth ?? 0) < 760

function togglePlaces() {
  panels.places = !panels.places
  if (panels.places && isNarrow()) panels.side = null
}

function toggleSide(side: Side) {
  panels.side = panels.side === side ? null : side
  if (panels.side && isNarrow()) panels.places = false
}

function goTo(monument: Monument) {
  scene.value?.focus(monument.position, MONUMENT_DISTANCE)
  if (isNarrow()) panels.places = false
}

// ---------- Fullscreen, walking and keys ----------

const isFull = ref(false)
/** Fills the page instead, where the browser has no fullscreen for this (Safari on iPhone). */
const isCovering = ref(false)
const isLooking = ref(false)

async function toggleFull() {
  if (isCovering.value) {
    isCovering.value = false
    return
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen()
    return
  }
  // Inside some other apps the browser neither allows nor refuses it.
  const request = document.fullscreenEnabled ? root.value!.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}) : undefined
  await Promise.race([request, new Promise((resolve) => setTimeout(resolve, request ? 1000 : 0))])
  isCovering.value = !document.fullscreenElement
}

const toggleWalk = () => world.value && tools?.walk(!isWalking.value)
const seeAll = () => world.value && tools?.navigation.seeAll(world.value.size)

function onKey(event: KeyboardEvent) {
  // With Ctrl held someone crouches, and doors open then too.
  const isDoor = event.code === 'KeyE' && isWalking.value
  if ((event.ctrlKey && !isDoor) || event.metaKey || event.altKey || event.repeat) return
  const target = event.target as HTMLElement
  if (target !== document.body && !root.value?.contains(target)) return
  if (target.matches('input:not([type="checkbox"], [type="range"]), select, textarea')) return
  if (isDoor) tools?.useDoor()
  // In the panel itself it goes from one thing to the next, as everywhere. Shift is held to run.
  else if (event.code === 'Tab' && isWalking.value && (!event.shiftKey || isLooking.value) && (target === document.body || canvas.value?.contains(target))) {
    toggleSide('clothes')
    if (panels.side) document.exitPointerLock()
  }
  else if ((event.code === 'KeyV' || event.code === 'KeyG') && scene.value) toggleWalk()
  else if (event.code === 'Home' && !isWalking.value && !target.matches('input')) seeAll()
  else if (event.code === 'KeyF') toggleFull()
  else if (event.code === 'Escape' && isCovering.value) isCovering.value = false
  else return
  event.preventDefault()
}

function onFullscreen() {
  isFull.value = document.fullscreenElement === root.value
  if (isFull.value) {
    takeKeys(['KeyW'])
  } else {
    giveKeysBack()
  }
}
const onPointerLock = () => (isLooking.value = !!document.pointerLockElement && !!canvas.value?.contains(document.pointerLockElement))

onMounted(() => {
  panels.places = !isNarrow()
  document.addEventListener('fullscreenchange', onFullscreen)
  document.addEventListener('pointerlockchange', onPointerLock)
  window.addEventListener('keydown', onKey)
  draw()
})

onBeforeUnmount(() => {
  isGone = true
  clearInterval(statsTimer)
  document.removeEventListener('fullscreenchange', onFullscreen)
  document.removeEventListener('pointerlockchange', onPointerLock)
  window.removeEventListener('keydown', onKey)
  if (document.fullscreenElement === root.value) document.exitFullscreen()
  stop()
})

// ---------- What the page says ----------

const title = computed(() => world.value?.worldName || world.value?.level || 'Map')
const summary = computed(() => {
  const info = world.value
  if (!info) return ''
  return [`${info.size.toLocaleString('en')} m`, info.custom && 'custom map', info.seed > 0 && `seed ${info.seed}`].filter(Boolean).join(', ')
})

const steps = computed<LoadStep[]>(() => {
  const ofWorld = ['world', 'heights', 'ground', 'ready'].indexOf(step.value)
  const list: LoadStep[] = ['Ask for the world', 'Load the land', hasWholeMap.value ? 'Load ground, water and biomes' : 'Load monuments'].map((text, i) => ({
    text,
    state: i < ofWorld ? 'done' : i === ofWorld ? 'running' : 'waiting',
  }))
  const current = bundleStep.value
  if (!current || current === 'ready') return list
  const ofBundles = ['scan', 'index', 'scene'].indexOf(current)
  const { found, indexed } = bundles.files
  const work: Partial<LoadStep>[] = [
    { text: 'Look through the folder', detail: `${found.value} files` },
    { text: 'Open Rust’s files', detail: `${indexed.value} of ${found.value}`, part: found.value ? indexed.value / found.value : undefined },
    progress.value?.total
      ? { text: 'Place objects', detail: `${progress.value.done} of ${progress.value.total}`, part: progress.value.done / progress.value.total }
      : { text: 'Place objects' },
  ]
  return [...list, ...work.map((item, i): LoadStep => ({ text: '', ...item, state: i < ofBundles ? 'done' : i > ofBundles || step.value !== 'ready' ? 'waiting' : 'running' }))]
})
const isLoading = computed(() => step.value !== 'ready' && !error.value && isOnline.value && isAllowed('map_terrain'))
const showSteps = computed(() => graphics.value === 'ready' && (isLoading.value || (bundleStep.value !== null && bundleStep.value !== 'ready')))

/** Why there is nothing on the map, when that isn't about to change by itself. */
const blocked = computed(() => {
  if (graphics.value !== 'ready' || world.value) return null
  if (!isAllowed('map_terrain')) return { title: 'Your account can’t open the map', text: 'It needs the map_terrain permission. The server owner sets it for your account in config.webpanel.json.' }
  if (!isOnline.value) return { title: 'Not connected', text: 'The map loads as soon as the server is connected.' }
  if (error.value) return { title: 'The map didn’t load', text: error.value, canRetry: true }
  return null
})

const status = computed(() => {
  if (!world.value) return ''
  if (!isOnline.value) return 'Not connected. The map stays as it was.'
  if (error.value) return error.value
  if (progress.value && bundleStep.value === 'ready') return `Loading what’s nearby, ${progress.value.done} of ${progress.value.total}`
  return ''
})

const canFollowTime = computed(() => serverHour.value !== null)

function setHour(event: Event) {
  settings.followServerTime = false
  settings.hour = Number((event.target as HTMLInputElement).value)
}
</script>

<template>
  <section ref="root" class="map3d" :class="{ covering: isCovering }" aria-label="3D map">
    <header>
      <button type="button" class="button small quiet" :aria-pressed="panels.places" title="Monuments" @click="togglePlaces"><MapPin :size="16" /><span>Monuments</span></button>
      <h2>{{ title }} <small v-if="summary">{{ summary }}</small></h2>
      <div class="tools">
        <button type="button" class="button small quiet walk" :aria-pressed="isWalking" :disabled="!world || graphics !== 'ready'" title="Walk (G)" @click="toggleWalk"><Footprints :size="16" /><span>Walk</span></button>
        <button type="button" class="button small quiet dress" :aria-pressed="panels.side === 'clothes'" title="Clothes of the player (Tab while walking)" @click="toggleSide('clothes')"><Shirt :size="16" /><span>Clothes</span></button>
        <button type="button" class="button small quiet" :aria-pressed="panels.side === 'view'" title="View" @click="toggleSide('view')"><SlidersHorizontal :size="16" /><span>View</span></button>
        <button type="button" class="button small quiet" :aria-pressed="panels.side === 'keys'" title="Controls" @click="toggleSide('keys')"><Keyboard :size="16" /><span>Controls</span></button>
        <button type="button" class="button small quiet" :title="isFull || isCovering ? 'Leave full screen (F)' : 'Full screen (F)'" :aria-label="isFull || isCovering ? 'Leave full screen' : 'Full screen'" @click="toggleFull">
          <component :is="isFull || isCovering ? Minimize : Maximize" :size="16" />
        </button>
      </div>
    </header>

    <div v-if="world && (!hasWholeMap || isOutdated) && !isNoticeClosed" class="notice">
      <p v-if="isOutdated"><strong>The server’s map doesn’t match this page.</strong> Some things may be missing or wrong until Carbon is updated. If the server has the WebPanelMap plugin, remove it, Carbon doesn’t need it anymore.</p>
      <p v-else-if="!isAllowed('map_view')"><strong>Your account doesn’t have the map_view permission.</strong> You see the shape of the land. Monuments, ground colors, rivers, roads and the server’s time need it.</p>
      <p v-else>
        <strong>The server’s Carbon is too old for the whole map.</strong> You see the shape of the land and the monuments. For ground colors, rivers, roads, trees and the server’s time, update Carbon. Until then the WebPanelMap plugin in
        <code>carbon/plugins</code> does the same, except on Carbon Vanilla.
      </p>
      <a v-if="isAllowed('map_view') && !isOutdated" class="button small" :href="PLUGIN_URL" download="WebPanelMap.cs"><Download :size="15" /> WebPanelMap.cs</a>
      <button v-if="isAllowed('map_view') && isOnline" type="button" class="button small quiet" @click="load"><RotateCw :size="15" /> Check again</button>
      <button type="button" class="button small quiet close" aria-label="Close this note" @click="isNoticeClosed = true"><X :size="16" /></button>
    </div>

    <div class="body">
      <aside v-show="panels.places" class="places">
        <MonumentList :world="world" :is-loading="isLoading || !world" @pick="goTo" />
        <GameFiles class="files" :bundles="bundles" />
      </aside>

      <div class="stage">
        <div ref="canvas" class="canvas" />
        <LoadSteps v-if="showSteps" class="steps" :class="{ centered: !world }" :steps="steps" />
        <template v-if="isWalking">
          <WalkSight class="sight" :prompt="prompt" />
          <p v-if="!isLooking" class="hint">Click to look around</p>
          <p v-else-if="isNoclip" class="hint">Flying through everything. O walks again</p>
          <HeadingStrip ref="strip" class="strip" />
        </template>
        <Compass v-else-if="world && graphics === 'ready'" ref="compass" class="compass" @look="(side) => tools?.navigation.lookTo(side)" />

        <MapNote ref="mapNote" class="middle" />

        <div v-if="graphics === 'missing'" class="blocked">
          <h3>This browser can’t draw the map</h3>
          <p>It needs WebGL 2. Turn on hardware acceleration in the browser’s settings and restart it, or try a current Chrome, Edge, Firefox or Safari.</p>
        </div>
        <div v-else-if="graphics === 'lost'" class="blocked">
          <h3>The graphics card stopped drawing</h3>
          <p>That happens after a driver update, sleep, or when memory runs out. Drawn again, the map uses half the memory.</p>
          <button type="button" class="button" @click="draw">Draw it again</button>
        </div>
        <div v-else-if="blocked" class="blocked">
          <h3>{{ blocked.title }}</h3>
          <p>{{ blocked.text }}</p>
          <button v-if="blocked.canRetry" type="button" class="button" @click="load">Try again</button>
        </div>
      </div>

      <aside v-if="panels.side" class="side">
        <ViewSettings v-if="panels.side === 'view'" :settings="settings" :stats="stats" :history="history" :has-models="!!bundles.files.library.value" />
        <ClothingPanel v-else-if="panels.side === 'clothes'" :client="bundles.files.library.value ? bundles.files.client.value : null" :state="player" />
        <MapKeys v-else />
      </aside>
    </div>

    <footer>
      <output for="map3d-hour" class="clock">{{ formatHour(hour) }}</output>
      <input id="map3d-hour" type="range" min="0" max="23.95" step="0.05" :value="hour" aria-label="Time of day" :aria-valuetext="formatHour(hour)" @input="setHour" />
      <label v-if="canFollowTime"><input v-model="settings.followServerTime" type="checkbox" /> Server time</label>
      <p class="status" role="status">{{ status }}</p>
      <p v-if="spot && world" class="spot">
        <span>{{ gridSquare(spot.position, world.size) }}</span><span title="x, y, z, the way teleportpos takes them">{{ spot.position.map((x) => (Math.round(x * 10) / 10 + 0).toFixed(1)).join(', ') }}</span><span class="slope">{{ Math.round(spot.slope) }}° slope</span>
      </p>
      <span v-if="stats" class="fps">{{ stats.fps }} fps</span>
    </footer>
  </section>
</template>

<style scoped>
.map3d {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 460px;
  background: var(--bg);
}

.covering {
  position: fixed;
  inset: 0;
  z-index: 90;
}

header,
footer {
  display: flex;
  flex: none;
  gap: 12px;
  align-items: center;
  padding: 6px 12px;
}

header {
  border-bottom: 1px solid var(--line);
}

h2 {
  min-width: 0;
  overflow: hidden;
  font-size: 15.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

h2 small {
  margin-left: 8px;
  color: var(--faint);
  font-size: 13px;
  font-stretch: 100%;
  font-weight: 400;
  letter-spacing: 0;
}

.tools {
  display: flex;
  gap: 2px;
  margin-left: auto;
}

.button[aria-pressed='true'] {
  background: var(--raised);
  color: var(--text);
  box-shadow: inset 0 0 0 1px var(--line-strong);
}

.button[aria-pressed='true'] svg {
  color: var(--ember);
}

.notice {
  display: flex;
  flex: none;
  gap: 8px;
  align-items: center;
  padding: 10px 12px 10px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  box-shadow: inset 3px 0 var(--warn);
  font-size: 14px;
  line-height: 1.5;
}

.notice p {
  flex: 1 1 420px;
  max-width: 86ch;
  margin-right: auto;
  color: var(--muted);
}

.notice strong {
  color: var(--text);
  font-weight: 600;
}

.notice code {
  color: var(--text);
  font-size: 0.92em;
}

.notice .close {
  padding: 0 8px;
}

.body {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
}

aside {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 276px;
  min-height: 0;
  background: var(--bg);
}

.places {
  border-right: 1px solid var(--line);
}

.places > :first-child {
  flex: 1;
}

.side {
  border-left: 1px solid var(--line);
}

.stage {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  background: var(--bg-sunken);
}

/* Markers are stacked by distance inside it, below everything else on the stage. */
.canvas {
  position: absolute;
  inset: 0;
  isolation: isolate;
}

.canvas :deep(canvas:focus-visible) {
  outline-offset: -2px;
}

.steps {
  position: absolute;
  bottom: 12px;
  left: 12px;
}

.steps.centered {
  bottom: 50%;
  left: 50%;
  transform: translate(-50%, 50%);
}

.sight {
  top: 50%;
  left: 50%;
}

.middle {
  left: 50%;
}

.strip {
  left: 50%;
}

.compass {
  right: 12px;
}

.hint {
  position: absolute;
  inset: auto auto 16px 50%;
  padding: 6px 12px;
  border-radius: var(--radius);
  background: var(--bg);
  font-size: 14px;
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.blocked {
  position: absolute;
  inset: 0;
  display: grid;
  gap: 10px;
  align-content: center;
  justify-items: center;
  padding: 24px;
  background: var(--bg-sunken);
  text-align: center;
}

.blocked h3 {
  font-size: 19px;
}

.blocked p {
  max-width: 44ch;
  color: var(--muted);
  font-size: 15px;
}

.blocked .button {
  margin-top: 8px;
}

footer {
  min-height: 44px;
  border-top: 1px solid var(--line);
  font-size: 13.5px;
}

footer input {
  margin: 0;
  accent-color: var(--ember);
}

.clock {
  width: 5ch;
  font-family: var(--mono);
  font-size: 13.5px;
}

footer [type='range'] {
  flex: 0 1 280px;
  min-width: 80px;
}

footer label {
  display: flex;
  flex: none;
  gap: 7px;
  align-items: center;
  color: var(--muted);
  cursor: pointer;
}

.status {
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spot {
  display: flex;
  flex: none;
  gap: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.fps {
  flex: none;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

@media (pointer: coarse) {
  .walk,
  .dress,
  .files {
    display: none;
  }
}

@container (max-width: 760px) {
  header .button span,
  h2 small,
  .slope,
  .fps {
    display: none;
  }

  header .button {
    min-height: 40px;
  }

  .notice {
    flex-wrap: wrap;
    padding-right: 48px;
  }

  .notice .close {
    position: absolute;
    right: 8px;
  }

  aside {
    position: absolute;
    inset: auto 0 0;
    z-index: 2;
    width: auto;
    max-height: 72%;
  }

  .places,
  .side {
    border: 0;
    border-top: 1px solid var(--line-strong);
  }

  footer [type='range'] {
    flex: 1;
  }

  .status:empty {
    display: none;
  }
}
</style>
