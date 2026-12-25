<script setup lang="ts">
import { Box, Download, Eye, FolderOpen, Footprints, Keyboard, Map as MapIcon, MapPin, Maximize, Minimize, PanelsTopLeft, RotateCw, Shirt, SlidersHorizontal, Video, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useKeptViews } from '../../map-editor/model/kept-views'
import CameraPanel from '../../map-editor/ui/CameraPanel.vue'
import DockWindow from '../../map-editor/ui/DockWindow.vue'
import GraphicsPanel from '../../map-editor/ui/GraphicsPanel.vue'
import KeysPanel from '../../map-editor/ui/KeysPanel.vue'
import { settingGroups } from '../../map-editor/ui/settings-list'
import StatusLine from '../../map-editor/ui/StatusLine.vue'
import ToolTips from '../../map-editor/ui/ToolTips.vue'
import ViewPanel from '../../map-editor/ui/ViewPanel.vue'
import { FAR_ZONES, type View } from '../../map-editor/ui/views'
import { VIEWER, type WindowId, Workspace } from '../../map-editor/ui/workspace'
import WorldMap from '../../map-editor/ui/WorldMap.vue'
import type { ServerConnection } from '../../server/types'
import { giveKeysBack, takeKeys } from './browser-keys'
import { loadCamera, saveCamera, worldKey } from './camera-memory'
import ClothingPanel from './ClothingPanel.vue'
import Compass from './Compass.vue'
import CopyTimings from './CopyTimings.vue'
import GameFiles from './GameFiles.vue'
import HeadingStrip from './HeadingStrip.vue'
import LoadSteps, { type LoadStep } from './LoadSteps.vue'
import { hintsFor, MOUSE_KEYS, TOUCH_KEYS } from './keys'
import MonumentList from './MonumentList.vue'
import MapNote from './MapNote.vue'
import WalkSight from './WalkSight.vue'
import { useBundles } from './use-bundles'
import type { FrameStats, MapScene } from './render/map-scene'
import type { MapTools, Spot } from './render/map-tools'
import type { PlayerState } from './render/player'
import { closeMemory, openMemory } from './render/memory-budget'
import { outfit } from './outfit'
import { flySettings, loadSettings, saveSettings, viewerSettings, walkSettings } from './settings'
import { useMapFromAbove } from './world/from-above'
import type { Monument } from './world/map-data'
import { formatHour } from './world/places'
import { useWorld, type MapPermissions } from './world/use-world'

/** The 3D map of a server. Looks and works like the Map Editor, whose panels it has: only the tools aren't there, and the letters fly. */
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
    tools.navigation.onPace = (speed) => {
      settings.flySpeed = speed
      mapNote.value?.show(`Flying speed ${speed} m/s`)
    }
    tools.setSettings(shownSettings())
    tools.setFlySettings(flySettings(settings))
    drawn.onContextLost = () => {
      stop(true)
      graphics.value = 'lost'
    }
    scene.value = drawn
    aim()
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
const shownSettings = () => ({ grid: settings.grid, contours: settings.contours, zones: settings.zones, zoneRange: settings.zoneRange >= FAR_ZONES ? Infinity : settings.zoneRange })
watch(shownSettings, (shows) => tools?.setSettings(shows))
watch(() => flySettings(settings), (flying) => tools?.setFlySettings(flying))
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
let keptPose = ''

/** So a reload, or a look at the flat map, doesn't start over from far away. */
function keepCamera() {
  if (!tools || !shown) return
  const { pose } = tools.navigation
  const now = JSON.stringify(pose)
  if (now === keptPose) return
  keptPose = now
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

const workspace = new Workspace(VIEWER)
const { free: room, splits, target, picture, isFitted, isHidden, isNarrow } = workspace
const layer = useTemplateRef('layer')
const observer = new ResizeObserver(([{ contentRect }]) => Object.assign(workspace.area, { width: contentRect.width, height: contentRect.height }))
const isNoticeClosed = ref(false)
const roomPlace = computed(() => ({ left: `${room.value.x}px`, top: `${room.value.y}px`, width: `${room.value.width}px`, height: `${room.value.height}px` }))
/** Fingers can't walk, and phones have no Rust to open. */
const isTouch = matchMedia('(pointer: coarse)').matches

function split(event: PointerEvent, { side, above, below }: (typeof splits.value)[number]) {
  const line = event.currentTarget as HTMLElement
  const area = layer.value!.getBoundingClientRect()
  line.setPointerCapture(event.pointerId)
  line.onpointermove = (e) => (above && below ? workspace.split(above, below, e.clientX - area.left, e.clientY - area.top) : workspace.resizeSide(side, e.clientX - area.left, e.clientY - area.top))
  line.onpointerup = line.onpointercancel = () => (line.onpointermove = null)
}

// What is looked at goes to the middle of what the panels leave free.
const aim = () => scene.value?.aimAt({ ...room.value, x: room.value.x - picture.value.x, y: room.value.y - picture.value.y }, picture.value)
watch([room, picture], aim)

/** Below their buttons, one at a time. */
const popup = ref<'view' | 'camera' | null>(null)
const togglePopup = (id: 'view' | 'camera') => (popup.value = popup.value === id ? null : id)
const popupPlace = computed(() => ({ top: `${room.value.y}px`, right: `${workspace.area.width - workspace.edge.value}px`, maxHeight: `${room.value.height}px` }))
watch(isHidden, (isOn) => isOn && (popup.value = null))

/** Pressed buttons would take the arrow keys and space from the map. Those who got here with Tab stay. */
function letGo(event: MouseEvent) {
  if (event.detail) (event.target as HTMLElement).closest('button')?.blur()
}

function goTo(monument: Monument) {
  scene.value?.focus(monument.position, MONUMENT_DISTANCE)
  if (isNarrow.value) workspace.close('places')
}

const hasModels = computed(() => !!bundles.files.library.value)
/** The same as in the Map Editor, but for what only a map that is being made has. Shift S and Shift D fly here. */
const views = computed<View<'grid' | 'contours' | 'labels' | 'zones'>[]>(() => [
  { id: 'grid', name: 'Map squares', about: 'The squares of the map in the game, A0 and so on' },
  { id: 'contours', name: 'Height lines', key: 'Shift H', about: 'Lines along places of the same height' },
  { id: 'labels', name: 'Monument names', key: 'Shift N', about: 'The names of monuments, over the map' },
  { id: 'zones', name: 'Volumes and triggers', key: 'Shift V', about: hasModels.value ? 'What nobody sees in the game, such as safe zones, radiation and no building' : 'Safe zones, radiation and other volumes are in Rust’s files. Open its folder under Models to see them', isOff: !hasModels.value },
])
const groups = settingGroups({ graphics: settings, view: settings }, workspace, 'The Map Editor')
const hints = computed(() => hintsFor(isWalking.value, isNoclip.value))

// ---------- The whole map from above, and kept views ----------

const title = computed(() => world.value?.worldName || world.value?.level || 'Map')
const { map: seenFromAbove, loadPaths } = useMapFromAbove(session, scene, title)
const isMapOpen = ref(false)
const worldMap = useTemplateRef('worldMap')
const whereabouts = () => tools?.whereabouts ?? null
watch(seenFromAbove, (map) => !map && (isMapOpen.value = false))

function toggleMap(isOpen = !isMapOpen.value) {
  if (isOpen && !seenFromAbove.value) return
  if (isOpen) {
    if (document.pointerLockElement) document.exitPointerLock()
    popup.value = null
    void loadPaths()
  }
  isMapOpen.value = isOpen
}

function goFromMap(at: Monument['position']) {
  toggleMap(false)
  scene.value?.focus(at, MONUMENT_DISTANCE)
}

const { kept, free, keep } = useKeptViews(computed(() => world.value && { size: world.value.size, name: ref(worldKey(world.value)) }))

function keepView(number: number) {
  if (!tools) return
  keep(number, tools.navigation.pose)
  mapNote.value?.show(`View ${number} is kept. Shift ${number} goes back to it`, 2600)
}

function goToView(number: number) {
  const pose = kept.value[number]
  if (!pose) return mapNote.value?.show(`No view ${number} yet. Ctrl Shift ${number} keeps this one`, 2600)
  if (isWalking.value) tools?.walk(false)
  tools?.navigation.goTo(pose)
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

/** What the keys open, as in the Map Editor. */
const WINDOW_KEYS: Record<string, WindowId | undefined> = { h: 'places', c: 'clothes', ',': 'graphics', '?': 'keys' }

function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  const isOnMap = !!canvas.value?.contains(target)
  const isMine = target === document.body || !!root.value?.contains(target)
  if (!isMine || event.metaKey || event.altKey) return
  if (isMapOpen.value) {
    if (event.key === 'Escape' || (event.code === 'KeyM' && !event.ctrlKey)) {
      if (!event.repeat) toggleMap(false)
    } else if (/^(Tab|Enter| |Shift)$/.test(event.key) || isWalking.value || event.ctrlKey) return
    else worldMap.value?.press(event)
    event.preventDefault()
    // Else the camera flies below it.
    return event.stopImmediatePropagation()
  }
  // With Ctrl held someone crouches, and doors open then too.
  const isDoor = event.code === 'KeyE' && isWalking.value
  if (event.repeat || target.matches('input:not([type="checkbox"], [type="range"]), select, textarea')) return
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1]
  if (event.ctrlKey && !isDoor) {
    if (!event.shiftKey || !digit || isWalking.value) return
    keepView(Number(digit))
    return event.preventDefault()
  }
  if (tools?.navigation.isFlying) return
  if (isDoor) tools?.useDoor()
  // In a panel it goes from one thing to the next, as everywhere. Shift is held to run.
  else if (event.code === 'Tab' && isWalking.value && (!event.shiftKey || isLooking.value) && (target === document.body || isOnMap)) {
    workspace.toggle('clothes')
    if (workspace.isSeen('clothes')) document.exitPointerLock()
  }
  else if (event.code === 'Tab' && !event.shiftKey && isOnMap) isHidden.value = !isHidden.value
  else if (event.code === 'KeyG' && scene.value) toggleWalk()
  else if (event.code === 'KeyM') toggleMap()
  else if (event.code === 'KeyF' || (event.key === 'F11' && root.value?.contains(target))) toggleFull()
  else if (event.code === 'Escape' && popup.value) popup.value = null
  else if (event.code === 'Escape' && isCovering.value) isCovering.value = false
  // Everything else moves who walks.
  else if (isWalking.value) return
  else if (event.code === 'Home' && !target.matches('input')) seeAll()
  else if (event.shiftKey && digit) goToView(Number(digit))
  else if (event.shiftKey && views.value.some((x) => x.key === `Shift ${event.code.replace('Key', '')}`)) {
    const { id, isOff } = views.value.find((x) => x.key === `Shift ${event.code.replace('Key', '')}`)!
    if (!isOff) settings[id] = !settings[id]
  }
  else if (WINDOW_KEYS[event.key]) workspace.toggle(WINDOW_KEYS[event.key]!)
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
  observer.observe(layer.value!)
  document.addEventListener('fullscreenchange', onFullscreen)
  document.addEventListener('pointerlockchange', onPointerLock)
  // Before the camera hears of them.
  window.addEventListener('keydown', onKey, true)
  draw()
})

onBeforeUnmount(() => {
  isGone = true
  clearInterval(statsTimer)
  document.removeEventListener('fullscreenchange', onFullscreen)
  document.removeEventListener('pointerlockchange', onPointerLock)
  window.removeEventListener('keydown', onKey, true)
  observer.disconnect()
  if (document.fullscreenElement === root.value) document.exitFullscreen()
  stop()
})

// ---------- What the page says ----------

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
  return ''
})
const loading = computed(() => (progress.value && bundleStep.value === 'ready' ? { text: 'Loading what’s nearby', done: progress.value.done, total: progress.value.total } : { text: '', done: 0, total: 0 }))

const canFollowTime = computed(() => serverHour.value !== null)

function setHour(value: number) {
  settings.followServerTime = false
  settings.hour = value
}
</script>

<template>
  <section ref="root" class="map-editor viewer" :class="{ covering: isCovering }" aria-label="3D map">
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

    <div ref="layer" class="workspace" :class="{ fitted: isFitted }">
      <div ref="canvas" class="canvas" :style="isFitted ? { left: `${picture.x}px`, top: `${picture.y}px`, width: `${picture.width}px`, height: `${picture.height}px` } : undefined" />
      <template v-if="!isHidden">
        <header class="top" @click="letGo">
          <div class="group">
            <h2 class="name"><b>{{ title }}</b><em v-if="summary" class="saved">{{ summary }}</em></h2>
          </div>
          <div class="group right">
            <button type="button" aria-label="Map" title="The whole map, as in the game (M)" :disabled="!seenFromAbove" @click="toggleMap(true)"><MapIcon :size="16" /><span>Map</span></button>
            <button v-if="!isTouch" type="button" class="more" aria-label="Walk" title="Walk around the map on foot (G)" :aria-pressed="isWalking" :disabled="!world || graphics !== 'ready'" @click="toggleWalk"><Footprints :size="16" /><span>Walk</span></button>
            <button type="button" class="more" aria-label="Camera" title="How fast the camera flies and walks, the mouse and the field of view" aria-controls="camera-panel" :aria-expanded="popup === 'camera'" @click="togglePopup('camera')"><Video :size="16" /><span>Camera</span></button>
            <button type="button" aria-label="View" title="What the map shows, and the time of day" aria-controls="view-panel" :aria-expanded="popup === 'view'" @click="togglePopup('view')"><Eye :size="16" /><span>View</span></button>
            <button type="button" class="more" aria-label="Only the map" title="Only the map, without the panels (Tab)" @click="isHidden = true"><PanelsTopLeft :size="16" /><span>Only map</span></button>
            <button type="button" :aria-label="isFull || isCovering ? 'Leave full screen' : 'Full screen'" :title="isFull || isCovering ? 'Leave full screen (F)' : 'Fill the screen (F)'" :aria-pressed="isFull || isCovering" @click="toggleFull"><component :is="isFull || isCovering ? Minimize : Maximize" :size="16" /><span>Fullscreen</span></button>
          </div>
        </header>
        <nav class="strip" aria-label="Panels" @click="letGo">
          <div class="open first">
            <button type="button" title="Monuments and other places (H)" :aria-pressed="workspace.isSeen('places')" @click="workspace.toggle('places')"><MapPin :size="18" />Places</button>
            <button v-if="!isTouch" type="button" title="The game’s own models, from the folder Rust is installed in" :aria-pressed="workspace.isSeen('models')" @click="workspace.toggle('models')"><Box :size="18" />Models</button>
            <button v-if="!isTouch" type="button" title="Clothes of the player (C)" :aria-pressed="workspace.isSeen('clothes')" @click="workspace.toggle('clothes')"><Shirt :size="18" />Clothes</button>
          </div>
          <div class="open last">
            <button type="button" title="What the mouse and the keys do (?)" :aria-pressed="workspace.isSeen('keys')" @click="workspace.toggle('keys')"><Keyboard :size="18" />Keys</button>
            <button type="button" title="Graphics and sound (,)" :aria-pressed="workspace.isSeen('graphics')" @click="workspace.toggle('graphics')"><SlidersHorizontal :size="18" />Settings</button>
          </div>
        </nav>
        <StatusLine :hints="isTouch ? [] : hints" :loading="loading" :is-across="isFitted" :spot="spot" :size="world?.size ?? 0">
          <template #place="{ position }"><span title="x, y, z, the way teleportpos takes them">{{ position.map((x) => (Math.round(x * 10) / 10 + 0).toFixed(1)).join(', ') }}</span></template>
          <span v-if="status" role="status">{{ status }}</span>
          <span v-if="world" :title="settings.followServerTime && canFollowTime ? 'The server’s time' : 'The time of day here. View sets it'">{{ formatHour(hour) }}</span>
          <span v-if="stats">{{ stats.fps }} fps</span>
        </StatusLine>
        <ViewPanel v-if="popup === 'view'" v-model:is-fitted="isFitted" :hour="hour" :views="views" :view="settings" :graphics="settings" :style="popupPlace" :kept="kept" :free="free" @update:hour="setHour" @close="popup = null" @keep="keepView" @go="goToView" @all="seeAll">
          <template #note><p v-if="settings.zones && hasModels" class="note">Green is a safe zone, yellow is radiation, and nobody can build in pink. They don’t show while you walk.</p></template>
          <template #time><label v-if="canFollowTime" class="check"><input v-model="settings.followServerTime" type="checkbox" /> Server time</label></template>
        </ViewPanel>
        <CameraPanel v-if="popup === 'camera'" :graphics="settings" :style="popupPlace" :is-walking="isWalking" @close="popup = null" />
      </template>
      <button v-else type="button" class="bring-back" title="Bring the panels back (Tab)" @click="isHidden = false"><PanelsTopLeft :size="16" /> Show panels</button>

      <template v-if="isWalking">
        <WalkSight :prompt="prompt" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + room.height / 2}px` }" />
        <p v-if="!isLooking" class="hint" :style="{ left: `${room.x + room.width / 2}px` }">Click to look around</p>
        <HeadingStrip ref="strip" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + 6}px`, maxWidth: `${room.width - 20}px` }" />
      </template>
      <Compass v-else-if="world && graphics === 'ready'" ref="compass" :style="{ left: `${workspace.edge.value - 88 - (popup ? 263 : 0)}px`, top: `${isHidden ? 46 : room.y + 9}px` }" @look="(side) => tools?.navigation.lookTo(side)" />
      <button v-if="!isTouch && world && !hasModels && !bundleStep && !isHidden && !workspace.isSeen('models')" type="button" class="rust" :style="{ left: `${room.x + 10}px`, top: `${room.y + 10}px` }" @click="workspace.open('models')"><FolderOpen :size="14" /> Show Rust’s models</button>
      <MapNote ref="mapNote" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + 14}px` }" />
      <p v-if="isNarrow && status" class="toast" role="status" :style="{ left: `${room.x + room.width / 2}px`, bottom: `${workspace.area.height - room.y - room.height + 10}px` }">{{ status }}</p>
      <LoadSteps v-if="showSteps" class="steps" :style="world ? { left: `${room.x + 10}px`, bottom: `${workspace.area.height - room.y - room.height + 10}px` } : { left: `${room.x + room.width / 2}px`, bottom: `${workspace.area.height - room.y - room.height / 2}px`, transform: 'translate(-50%, 50%)' }" :steps="steps" />
      <div v-if="graphics === 'missing'" class="blocked" :style="roomPlace">
        <h3>This browser can’t draw the map</h3>
        <p>It needs WebGL 2. Turn on hardware acceleration in the browser’s settings and restart it, or try a current Chrome, Edge, Firefox or Safari.</p>
      </div>
      <div v-else-if="graphics === 'lost'" class="blocked" :style="roomPlace">
        <h3>The graphics card stopped drawing</h3>
        <p>That happens after a driver update, sleep, or when memory runs out. Drawn again, the map uses half the memory.</p>
        <button type="button" class="button" @click="draw">Draw it again</button>
      </div>
      <div v-else-if="blocked" class="blocked" :style="roomPlace">
        <h3>{{ blocked.title }}</h3>
        <p>{{ blocked.text }}</p>
        <button v-if="blocked.canRetry" type="button" class="button" @click="load">Try again</button>
      </div>

      <DockWindow id="places" title="Places" hotkey="H" :workspace="workspace"><MonumentList :world="world" :is-loading="isLoading || !world" @pick="goTo" /></DockWindow>
      <template v-if="!isTouch">
        <DockWindow id="models" title="Rust’s models" :workspace="workspace"><GameFiles :bundles="bundles" /></DockWindow>
        <DockWindow id="clothes" title="Clothes" hotkey="C" :workspace="workspace"><ClothingPanel :client="hasModels ? bundles.files.client.value : null" :state="player" /></DockWindow>
      </template>
      <DockWindow id="graphics" title="Settings" hotkey="," :workspace="workspace"><GraphicsPanel :groups="groups" :stats="stats"><CopyTimings v-if="stats" :settings="settings" :stats="stats" :history="history" /></GraphicsPanel></DockWindow>
      <DockWindow id="keys" title="Keys" hotkey="?" :workspace="workspace"><KeysPanel :groups="isTouch ? TOUCH_KEYS : MOUSE_KEYS" /></DockWindow>
      <span v-for="x in splits" :key="x.key" class="split" :class="{ flat: x.isFlat }" :style="{ left: `${x.box.x}px`, top: `${x.box.y}px`, width: `${x.box.width}px`, height: `${x.box.height}px` }" @pointerdown="split($event, x)" />
      <span v-if="target" class="target" :style="{ left: `${target.x}px`, top: `${target.y}px`, width: `${target.width}px`, height: `${target.height}px` }" />
      <WorldMap v-if="isMapOpen && seenFromAbove" ref="worldMap" :map="seenFromAbove" :whereabouts="whereabouts" @close="toggleMap(false)" @go="goFromMap" />
    </div>
    <ToolTips v-if="root" :area="root" />
  </section>
</template>

<style src="../../map-editor/map-editor.css"></style>
<style src="../../map-editor/ui/panels.css"></style>
<style src="../../map-editor/ui/bars.css"></style>
<style scoped>
/* In its place in the Control Panel, and not over the whole page. */
.map-editor.viewer {
  position: relative;
  z-index: auto;
  inset: auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 460px;
}

.map-editor.viewer.covering {
  position: fixed;
  z-index: 90;
  inset: 0;
}

.map-editor.viewer > .workspace {
  position: relative;
  inset: auto;
  flex: 1;
  min-height: 0;
}

.canvas :deep(canvas:focus-visible) {
  outline-offset: -2px;
}

.name {
  font-size: inherit;
  font-stretch: inherit;
}

.top button:disabled {
  opacity: 0.45;
}

/* The first ones have no tools above them. */
.map-editor .workspace > .strip .first {
  border: 0;
}

.notice {
  display: flex;
  flex: none;
  gap: 8px;
  align-items: center;
  padding: 8px 10px 8px 14px;
  border-bottom: 1px solid var(--edge);
  background: var(--surface);
  box-shadow: inset 3px 0 var(--warn);
  font-size: 13px;
  line-height: 1.45;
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

.steps {
  position: absolute;
  z-index: 1;
}

.hint {
  position: absolute;
  z-index: 1;
  bottom: 42px;
  padding: 5px 11px;
  background: var(--glass);
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.blocked {
  position: absolute;
  z-index: 1;
  display: grid;
  gap: 8px;
  align-content: center;
  justify-items: center;
  padding: 24px;
  text-align: center;
}

.map-editor .blocked h3 {
  color: var(--text);
  font-size: 17px;
}

.blocked p {
  max-width: 44ch;
  color: var(--muted);
  font-size: 13.5px;
}

.blocked .button {
  margin-top: 8px;
}

@media (max-width: 800px) {
  .notice {
    position: relative;
    flex-wrap: wrap;
    padding-right: 48px;
  }

  .notice .close {
    position: absolute;
    top: 6px;
    right: 6px;
  }
}
</style>
