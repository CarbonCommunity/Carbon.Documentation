<script setup lang="ts">
import { Check, ChevronDown, ChevronRight, Circle, FolderOpen, Landmark, Loader2, MapPin, Maximize2, Minimize2, PersonStanding, RotateCw, Settings2, X } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { selectedServer, type Server } from '../ControlPanel.SaveLoad'
import type { AssetClient } from './assets/AssetClient'
import type { LibraryInfo } from './assets/AssetLibrary'
import { folderFromFileList, type PickedFolder, pickWithDirectoryPicker, rememberedFolder, type RememberedFolder, supportsDirectoryPicker, validate, forgetFolder } from './assets/BundleFolder'
import { withBase } from 'vitepress'
import { MapDataClient, type MapWorldInfo, type Monument, PLUGIN_URL as PLUGIN_PATH, PluginMissingError, PROTOCOL_VERSION, TerrainMapKind } from './data/MapData'
import type { FrameStats, MapScene, ViewerSettings } from './render/MapScene'
import { emptyProfile, type FrameBreakdown } from './render/FrameProfiler'
import type { LoadProgress } from './render/PropLoader'

const SETTINGS_KEY = 'carbon-map-viewer-settings'
const PLUGIN_URL = withBase(PLUGIN_PATH)

const container = ref<HTMLElement | null>(null)
const viewer = ref<HTMLElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)

const settings = reactive<ViewerSettings & { labels: boolean; followServerTime: boolean; hour: number }>({
  shadows: true,
  grass: true,
  detail: 1,
  textureSize: 512,
  viewDistance: 4000,
  postProcessing: true,
  volumetricFog: true,
  fog: 0.5,
  labels: true,
  followServerTime: true,
  hour: 12,
  ...JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(SETTINGS_KEY)) || '{}'),
})

const status = ref('')
const error = ref('')
const pluginMissing = ref(false)
const protocolMismatch = ref(false)
const world = shallowRef<MapWorldInfo | null>(null)
const progress = ref<LoadProgress | null>(null)
const library = ref<LibraryInfo | null>(null)
const libraryName = ref('')
const libraryError = ref('')
const libraryLoading = ref('')
const remembered = shallowRef<RememberedFolder | null>(null)
const showMonuments = ref(false)
const monumentFilter = ref('')

/** Rust's map grid reference (A0 top-left, ~146 m cells) for a world position. */
function gridRef(position: [number, number, number]) {
  const size = world.value?.size ?? 0
  if (!size) return ''
  const cell = 146.28571
  const col = Math.max(0, Math.floor((position[0] + size / 2) / cell))
  const row = Math.max(0, Math.floor((size / 2 - position[2]) / cell))
  let letters = ''
  for (let c = col; c >= 0; c = Math.floor(c / 26) - 1) letters = String.fromCharCode(65 + (c % 26)) + letters
  return `${letters}${row}`
}

const monumentList = computed(() => {
  const filter = monumentFilter.value.trim().toLowerCase()
  return (world.value?.monuments ?? [])
    .filter((m) => m.label && (!filter || m.label.toLowerCase().includes(filter)))
    .map((m) => ({ monument: m, grid: gridRef(m.position) }))
    .sort((a, b) => a.monument.label.localeCompare(b.monument.label) || a.grid.localeCompare(b.grid))
})
const stats = ref<FrameStats>({
  fps: 0,
  calls: 0,
  triangles: 0,
  worstFrame: 0,
  work: 0,
  queued: 0,
  profile: emptyProfile(),
  props: { instancedBatches: 0, staticGroups: 0, instances: 0, drawn: 0 },
  grass: { cells: 0, instances: 0, batches: 0 },
  paths: { chunks: 0, drawn: 0, geometries: 0 },
})
const showSettings = ref(true)

/** Frame-time breakdowns, for the stats line and "Copy profile". */
const JOB_NAMES = ['compile', 'geometry', 'textures']
const profileHistory: FrameStats[] = []
function describe(frame: FrameBreakdown, limit = 4) {
  const parts = Object.entries(frame.phases)
    .concat([['between frames', Math.max(0, frame.interval - frame.cpu)]])
    .filter(([, ms]) => ms >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, ms]) => `${name} ${ms < 10 ? ms.toFixed(1) : Math.round(ms)}`)
  return parts.join(' · ')
}
const frameLine = computed(() => {
  const p = stats.value.profile
  if (!p.average.interval) return ''
  const gpu = p.gpu ? ` · GPU ${p.gpu.average.toFixed(1)}` : ''
  return `frame ${p.average.interval.toFixed(1)} ms: ${describe(p.average)}${gpu}`
})
const worstLine = computed(() => {
  const p = stats.value.profile
  const w = p.worst
  if (!w) return ''
  const extra: string[] = []
  if (w.programs > 0) extra.push(`${w.programs} shader${w.programs === 1 ? '' : 's'} compiled in render (${[...new Set(w.shaders ?? [])].join(', ')})`)
  if (w.messages >= 1) extra.push(`worker replies ${Math.round(w.messages)}`)
  const slowest = p.slowestJob.reduce((best, ms, i) => (ms > p.slowestJob[best] ? i : best), 0)
  if (p.slowestJob[slowest] >= 4) extra.push(`slowest ${JOB_NAMES[slowest]} job ${Math.round(p.slowestJob[slowest])}`)
  if (p.gpu && p.gpu.worst >= 16) extra.push(`GPU worst ${Math.round(p.gpu.worst)}`)
  if (p.longTasks) extra.push(`${p.longTasks} long task${p.longTasks === 1 ? '' : 's'}`)
  return `worst ${Math.round(w.interval)} ms: ${describe(w, 3)}${extra.length ? ' · ' + extra.join(' · ') : ''}`
})
const copied = ref(false)
async function copyProfile() {
  const report = {
    userAgent: navigator.userAgent,
    settings: { ...settings },
    windows: profileHistory.map((s) => ({ fps: s.fps, calls: s.calls, triangles: s.triangles, queued: s.queued, props: s.props, grass: s.grass, paths: s.paths, profile: s.profile })),
  }
  await navigator.clipboard.writeText(JSON.stringify(report, (_, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 10) / 10 : v), 1))
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

/**
 * Fullscreen: the browser's Fullscreen API where there is one, otherwise (iOS Safari) the viewer
 * just covers the page.
 */
const fullscreen = ref(false)
const fullscreenFallback = ref(false)
async function toggleFullscreen() {
  const el = viewer.value
  if (!el) return
  if (fullscreenFallback.value) {
    fullscreenFallback.value = false
    fullscreen.value = false
    return
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {})
    return
  }
  if (el.requestFullscreen && document.fullscreenEnabled) {
    // Some embedders neither grant nor refuse: give it a moment, then cover the page instead.
    const entered = await Promise.race([
      el.requestFullscreen({ navigationUI: 'hide' }).then(
        () => true,
        () => false
      ),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000)),
    ])
    if (entered || document.fullscreenElement === el) {
      return
    }
  }
  fullscreenFallback.value = true
  fullscreen.value = true
}
function onFullscreenChange() {
  const native = !!viewer.value && document.fullscreenElement === viewer.value
  if (native) {
    fullscreenFallback.value = false
  }
  fullscreen.value = native || fullscreenFallback.value
}
/** First-person walking, and whether the mouse is captured for looking around. */
const walking = ref(false)
const pointerLocked = ref(false)
function toggleWalking() {
  if (!scene) return
  scene.setWalking(!scene.walking)
}
function onPointerLockChange() {
  pointerLocked.value = !!document.pointerLockElement && !!viewer.value?.contains(document.pointerLockElement)
}
function onFullscreenKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
  if (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    toggleWalking()
  } else if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    toggleFullscreen()
  } else if (e.code === 'Escape' && fullscreenFallback.value) {
    fullscreenFallback.value = false
    fullscreen.value = false
  }
}
const webglError = ref('')

/** The bundles folder load, shown as a progress card: read the folder, index it, build the scene. */
type LoadStep = 'scan' | 'index' | 'scene'
const LOAD_STEPS: LoadStep[] = ['scan', 'index', 'scene']
const contentLoad = reactive({ active: false, hidden: false, step: 'scan' as LoadStep, folder: '', found: 0, indexed: 0, bundles: 0, startedAt: 0, error: '' })
const now = ref(Date.now())
let assetRun = 0

function beginLoad(step: LoadStep, folder = contentLoad.folder) {
  if (!contentLoad.active || contentLoad.error) {
    Object.assign(contentLoad, { active: true, hidden: false, folder, found: 0, indexed: 0, bundles: 0, startedAt: Date.now(), error: '' })
  }
  contentLoad.step = step
}

function finishLoad() {
  contentLoad.active = false
}

function failLoad(message: string) {
  contentLoad.error = message
  contentLoad.active = true
  contentLoad.hidden = false
}

const onScan = (found: number, folderName: string) => {
  if (found === 0) beginLoad('scan', folderName)
  contentLoad.found = found
}

const loadSteps = computed(() => {
  const current = LOAD_STEPS.indexOf(contentLoad.step)
  const details: Record<LoadStep, [string, string]> = {
    scan: ['Reading the folder', contentLoad.found ? `${contentLoad.found.toLocaleString()} bundle files found` : 'Listing files…'],
    index: ['Indexing bundles', contentLoad.bundles ? `${contentLoad.indexed.toLocaleString()} / ${contentLoad.bundles.toLocaleString()}` : ''],
    scene: ['Building the scene', !world.value ? 'Waiting for the server map…' : progress.value?.label ? progress.value.label : 'Preparing…'],
  }
  return LOAD_STEPS.map((key, i) => ({ key, title: details[key][0], detail: details[key][1], state: i < current ? 'done' : i === current ? 'active' : 'pending' }))
})

/** 0-1 for a measurable step, null while the amount of work isn't known. */
const loadFraction = computed<number | null>(() => {
  if (contentLoad.step === 'index' && contentLoad.bundles) return contentLoad.indexed / contentLoad.bundles
  if (contentLoad.step === 'scene' && progress.value?.total) return progress.value.done / progress.value.total
  return null
})
const loadElapsed = computed(() => Math.max(0, Math.round((now.value - contentLoad.startedAt) / 1000)))

let scene: MapScene | null = null
let assetClient: AssetClient | null = null
let mapClient: MapDataClient | null = null
let loadToken = 0
let mapsReady: Promise<void> | null = null
let uiTimer: ReturnType<typeof setInterval> | null = null
let timeTimer: ReturnType<typeof setInterval> | null = null

const canConnect = computed(() => !!selectedServer.value?.IsConnected && !!selectedServer.value?.Bridge)
const worldSummary = computed(() => {
  const w = world.value
  if (!w) return ''
  const kind = !w.procedural && !w.custom && w.level ? `level "${w.level}"` : w.custom ? 'custom map' : 'procedural'
  return `${w.worldName || w.level || 'World'} · ${w.size.toLocaleString()} m · ${kind}${w.seed ? ` · seed ${w.seed}` : ''}`
})
const serverHour = ref<number | null>(null)

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

function hourToDirections(hour: number): { sun: [number, number, number]; moon: [number, number, number] } {
  // Sunrise in the east (+X) at 6:00, noon high in the south (-Z), sunset in the west.
  const t = ((hour - 6) / 12) * Math.PI
  const sun: [number, number, number] = [Math.cos(t), Math.sin(t) * 0.92, -0.38 * Math.max(0.2, Math.sin(t))]
  return { sun, moon: [-sun[0], -sun[1] * 0.8 + 0.2, -sun[2]] }
}

function applyManualTime() {
  if (!scene || settings.followServerTime) return
  const d = hourToDirections(settings.hour)
  scene.setTime(d.sun, d.moon)
}

async function pollServerTime() {
  if (!mapClient || pluginMissing.value || !settings.followServerTime) return
  try {
    const time = await mapClient.time()
    if (time && scene && settings.followServerTime) {
      serverHour.value = time.hour
      scene.setTime(time.sunDirection, time.moonDirection)
    }
  } catch {
    /* plugin gone or timed out — keep the last sky */
  }
}

async function loadWorld(server: Server) {
  const token = ++loadToken
  error.value = ''
  pluginMissing.value = false
  protocolMismatch.value = false
  progress.value = null
  world.value = null
  mapClient?.dispose()
  const client = new MapDataClient(server)
  mapClient = client
  const { TerrainField } = await import('./render/TerrainField')
  const stale = () => token !== loadToken || !scene

  try {
    status.value = 'Requesting world info…'
    let info: MapWorldInfo
    let height = null
    try {
      info = await client.worldInfo()
      protocolMismatch.value = info.protocol !== PROTOCOL_VERSION
    } catch (ex) {
      if (!(ex instanceof PluginMissingError)) throw ex
      pluginMissing.value = true
      status.value = 'Plugin not found — loading terrain from Carbon…'
      const legacy = await client.legacyTerrain()
      info = legacy.info
      height = legacy.height
    }
    if (stale()) return
    status.value = 'Downloading heightmap…'
    height ??= await client.terrainMap(TerrainMapKind.Height)
    if (!height || stale()) {
      throw new Error('The server sent no heightmap.')
    }
    const field = new TerrainField(info, height)
    scene!.setWorld(info, field)
    world.value = info
    if (info.time) serverHour.value = info.time.hour
    applyManualTime()

    if (!pluginMissing.value) {
      status.value = 'Downloading splat, biome, topology and water maps…'
      mapsReady = (async () => {
        const kinds = [TerrainMapKind.Splat, TerrainMapKind.Biome, TerrainMapKind.Water, TerrainMapKind.Alpha, TerrainMapKind.Topology]
        const maps = await Promise.all(kinds.map((k) => client.terrainMap(k).catch(() => null)))
        if (stale()) return
        const [splat, biome, water, alpha, topology] = maps
        if (biome) field.setBiome(biome)
        if (splat) field.setSplat(splat)
        if (water) field.setWater(water)
        if (alpha) field.setAlpha(alpha)
        // Grass placement tests topology (no grass on roads, monuments, beaches…).
        if (topology) field.setTopology(topology)
        scene!.refreshTerrainMaps(info)
      })()
      await mapsReady
    } else {
      mapsReady = Promise.resolve()
    }
    if (stale()) return
    status.value = ''
    if (library.value) {
      startAssets()
    }
  } catch (ex) {
    if (token === loadToken) {
      status.value = ''
      error.value = ex instanceof PluginMissingError ? 'The server did not answer the map requests.' : ex instanceof Error ? ex.message : String(ex)
    }
  }
}

async function startAssets() {
  const info = world.value
  if (!scene || !assetClient || !info || !mapClient) return
  const run = ++assetRun
  beginLoad('scene', libraryName.value)
  await mapsReady
  if (run !== assetRun || !scene || !assetClient) return
  const client = mapClient
  const missing = pluginMissing.value
  scene.clearAssets()
  scene
    .loadAssets(
      assetClient,
      info,
      () => (missing ? client.legacyPrefabs() : client.prefabs()),
      () => (missing ? Promise.resolve(null) : client.resources()),
      () => (missing ? Promise.resolve(null) : client.paths()),
      (p) => {
        if (run === assetRun) progress.value = p.label ? p : null
      }
    )
    .then(() => {
      if (run === assetRun) finishLoad()
    })
    .catch((ex) => {
      console.error('Map viewer: asset loading failed', ex)
      if (run !== assetRun) return
      libraryError.value = ex instanceof Error ? ex.message : String(ex)
      failLoad(libraryError.value)
    })
}

async function openFolder(folder: PickedFolder | null) {
  if (!folder) return
  beginLoad('scan', folder.name)
  contentLoad.found = folder.files.length
  const problem = validate(folder)
  if (problem) {
    libraryError.value = problem
    failLoad(problem)
    return
  }
  libraryError.value = ''
  libraryLoading.value = `Indexing ${folder.files.length} bundle files…`
  contentLoad.step = 'index'
  contentLoad.bundles = folder.files.length
  try {
    if (!assetClient) {
      const { AssetClient } = await import('./assets/AssetClient')
      assetClient = new AssetClient()
    }
    const info = await assetClient.open(folder.files, (done, total) => {
      libraryLoading.value = `Indexing bundles ${done} / ${total}…`
      contentLoad.indexed = done
      contentLoad.bundles = total
    })
    library.value = info
    libraryName.value = folder.name
    remembered.value = null
    if (world.value) {
      startAssets()
    } else {
      finishLoad() // the scene is built once the server map arrives
    }
  } catch (ex) {
    libraryError.value = ex instanceof Error ? ex.message : String(ex)
    failLoad(libraryError.value)
  } finally {
    libraryLoading.value = ''
  }
}

async function pickFolder() {
  libraryError.value = ''
  if (supportsDirectoryPicker) {
    try {
      await openFolder(await pickWithDirectoryPicker(onScan))
    } catch (ex) {
      if ((ex as DOMException)?.name !== 'AbortError') {
        libraryError.value = ex instanceof Error ? ex.message : String(ex)
        failLoad(libraryError.value)
      }
    }
  } else {
    folderInput.value?.click()
  }
}

function onFolderInput(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files && input.files.length > 0) {
    openFolder(folderFromFileList(input.files))
  }
  input.value = ''
}

async function reconnectFolder() {
  const folder = await remembered.value?.open(onScan)
  if (!folder) {
    libraryError.value = 'Read access to the folder was not granted.'
    finishLoad()
    return
  }
  openFolder(folder)
}

async function unloadFolder() {
  assetRun++
  finishLoad()
  scene?.clearAssets()
  assetClient?.dispose()
  assetClient = null
  library.value = null
  libraryName.value = ''
  progress.value = null
  await forgetFolder()
}

function focusMonument(monument: Monument) {
  scene?.focus(monument.position, 220)
}

watch(
  () => [selectedServer.value, canConnect.value] as const,
  ([server, connected]) => {
    if (server && connected && scene) {
      loadWorld(server as Server)
    } else {
      loadToken++
      world.value = null
      status.value = ''
    }
  }
)

watch(
  () => [settings.shadows, settings.grass, settings.detail, settings.viewDistance, settings.textureSize, settings.postProcessing, settings.volumetricFog, settings.fog],
  () => {
    scene?.setSettings({ shadows: settings.shadows, grass: settings.grass, detail: settings.detail, textureSize: settings.textureSize, viewDistance: settings.viewDistance, postProcessing: settings.postProcessing, volumetricFog: settings.volumetricFog, fog: settings.fog })
    saveSettings()
  }
)

watch(
  () => [settings.followServerTime, settings.hour, settings.labels],
  () => {
    if (settings.followServerTime) pollServerTime()
    else applyManualTime()
    scene?.setMarkersEnabled(settings.labels)
    saveSettings()
  }
)

watch(
  () => settings.textureSize,
  () => {
    if (library.value && world.value) startAssets()
  }
)

onMounted(async () => {
  if (!container.value) return
  try {
    const { MapScene } = await import('./render/MapScene')
    scene = new MapScene(container.value, { shadows: settings.shadows, grass: settings.grass, detail: settings.detail, textureSize: settings.textureSize, viewDistance: settings.viewDistance, postProcessing: settings.postProcessing, volumetricFog: settings.volumetricFog, fog: settings.fog })  } catch (ex) {
    webglError.value = `WebGL 2 is required for the 3D map (${ex instanceof Error ? ex.message : ex}).`
    return
  }
  scene.setMarkersEnabled(settings.labels)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('pointerlockchange', onPointerLockChange)
  window.addEventListener('keydown', onFullscreenKey)
  scene.onWalkChange = (on) => (walking.value = on)
  uiTimer = setInterval(() => {
    if (!scene) return
    if (stats.value !== scene.stats) {
      stats.value = scene.stats
      profileHistory.push(scene.stats)
      if (profileHistory.length > 40) profileHistory.shift()
    }
    if (contentLoad.active) now.value = Date.now()
  }, 100)
  timeTimer = setInterval(pollServerTime, 20000)

  remembered.value = await rememberedFolder()
  if (remembered.value?.granted) {
    reconnectFolder()
  }
  if (selectedServer.value && canConnect.value) {
    loadWorld(selectedServer.value as Server)
  }
})

onUnmounted(() => {
  loadToken++
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('pointerlockchange', onPointerLockChange)
  window.removeEventListener('keydown', onFullscreenKey)
  if (document.fullscreenElement && document.fullscreenElement === viewer.value) {
    document.exitFullscreen().catch(() => {})
  }
  if (uiTimer) clearInterval(uiTimer)
  if (timeTimer) clearInterval(timeTimer)
  mapClient?.dispose()
  assetClient?.dispose()
  scene?.dispose()
  scene = null
  assetClient = null
})

const formatHour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`
</script>

<template>
  <div ref="viewer" class="map-viewer relative h-[calc(100dvh-var(--vp-nav-height,64px))] w-full overflow-hidden bg-[#0b0e12]" :class="{ 'map-viewer-cover': fullscreenFallback }">
    <!-- z-0: its own stacking context, so markers (z-index by distance) stay under the panels. -->
    <div ref="container" class="absolute inset-0 z-0"></div>

    <!-- Bundles loading -->
    <div v-if="contentLoad.active && !contentLoad.hidden" class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4" :class="{ 'bg-black/30': contentLoad.step !== 'scene' || contentLoad.error }">
      <div class="map-panel map-load pointer-events-auto w-[23rem] max-w-full !p-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="text-[13px] font-semibold text-white/90">{{ contentLoad.error ? 'Could not load the bundles' : 'Loading Rust content' }}</div>
            <div v-if="contentLoad.folder" class="truncate text-white/45">{{ contentLoad.folder }}</div>
          </div>
          <button v-if="!contentLoad.error" class="map-button shrink-0" title="Keep loading in the background" @click="contentLoad.hidden = true">Hide</button>
          <button v-else class="map-button shrink-0" @click="finishLoad"><X :size="12" /> Close</button>
        </div>

        <div v-if="contentLoad.error" class="mt-3 text-red-300">{{ contentLoad.error }}</div>
        <template v-else>
          <ol class="mt-3 space-y-2">
            <li v-for="step in loadSteps" :key="step.key" class="flex items-start gap-2" :class="{ 'text-white/35': step.state === 'pending' }">
              <span class="mt-px flex h-4 w-4 shrink-0 items-center justify-center">
                <Check v-if="step.state === 'done'" :size="14" class="text-emerald-400" />
                <Loader2 v-else-if="step.state === 'active'" :size="14" class="animate-spin text-sky-300" />
                <Circle v-else :size="10" />
              </span>
              <span class="min-w-0">
                <span :class="step.state === 'active' ? 'text-white/90' : ''">{{ step.title }}</span>
                <span v-if="step.detail && step.state === 'active'" class="block truncate text-white/50">{{ step.detail }}</span>
              </span>
            </li>
          </ol>
          <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div v-if="loadFraction !== null" class="h-full rounded-full bg-sky-400/85 transition-[width] duration-200" :style="{ width: `${Math.max(2, loadFraction * 100)}%` }"></div>
            <div v-else class="map-load-indeterminate h-full w-1/3 rounded-full bg-sky-400/70"></div>
          </div>
          <div class="mt-2 flex justify-between text-[11px] text-white/40">
            <span>Read locally, nothing is uploaded</span>
            <span>
              <template v-if="contentLoad.step === 'scene' && progress?.missing">{{ progress.missing }} missing · </template>
              {{ loadElapsed }}s
            </span>
          </div>
        </template>
      </div>
    </div>

    <!-- World / status, monuments -->
    <div class="pointer-events-none absolute left-3 top-3 flex max-h-[calc(100%-4.5rem)] max-w-[min(32rem,60%)] flex-col items-start gap-2">
    <div class="map-panel pointer-events-auto">
      <div v-if="!selectedServer" class="text-white/70">Select a server to view its map.</div>
      <div v-else-if="!selectedServer.IsConnected" class="text-white/70">Connect to the server to view its map.</div>
      <div v-else-if="!selectedServer.Bridge" class="text-white/70">The 3D map needs a WebPanel (Bridge) connection.</div>
      <template v-else>
        <div v-if="worldSummary" class="font-semibold text-white/90">{{ worldSummary }}</div>
        <div v-if="status" class="mt-1 flex items-center gap-1.5 text-white/70"><Loader2 :size="12" class="animate-spin" /> {{ status }}</div>
        <div v-if="progress && (!contentLoad.active || contentLoad.hidden)" class="mt-1 text-white/70">
          <div class="flex items-center gap-1.5">
            <Loader2 :size="12" class="animate-spin" /> {{ progress.label }}
            <span v-if="progress.total">{{ progress.done }} / {{ progress.total }}</span>
          </div>
          <div v-if="progress.total" class="mt-1 h-1 w-56 overflow-hidden rounded bg-white/10">
            <div class="h-full bg-sky-400/80 transition-all" :style="{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }"></div>
          </div>
        </div>
        <div v-if="error" class="mt-1 text-red-300">{{ error }}</div>
        <div v-if="pluginMissing" class="mt-2 text-amber-200/90">
          Showing terrain heights only. Install the
          <a :href="PLUGIN_URL" download="WebPanelMap.cs" class="underline">WebPanelMap plugin</a>
          (drop it into <code>carbon/plugins</code>) for splat, biome and water maps, trees and the live sky.
        </div>
        <div v-else-if="protocolMismatch" class="mt-2 text-amber-200/90">
          The server runs a different WebPanelMap version — <a :href="PLUGIN_URL" download="WebPanelMap.cs" class="underline">update the plugin</a>.
        </div>
        <div v-if="world && !library && !libraryLoading" class="mt-2 text-white/60">
          Pick your Rust client's <b>Bundles</b> folder to see monuments, rocks, trees and real terrain textures. Files are read locally and never uploaded.
        </div>
      </template>
    </div>

    <div v-if="world && world.monuments.some((m) => m.label)" class="map-panel pointer-events-auto flex min-h-0 w-64 flex-col !p-0">
      <button class="flex w-full items-center gap-1.5 px-3 py-1.5 text-left" @click="showMonuments = !showMonuments">
        <component :is="showMonuments ? ChevronDown : ChevronRight" :size="13" class="text-white/50" />
        <Landmark :size="13" />
        <span class="font-semibold">Monuments</span>
        <span class="ml-auto text-white/40">{{ world.monuments.filter((m) => m.label).length }}</span>
      </button>
      <template v-if="showMonuments">
        <div class="border-t border-white/10 px-2 py-1.5">
          <input v-model="monumentFilter" type="search" placeholder="Filter…" class="map-search w-full" />
        </div>
        <ul class="map-monument-list min-h-0 flex-1 overflow-y-auto pb-1">
          <li v-for="entry in monumentList" :key="`${entry.monument.label}|${entry.monument.position.join(',')}`">
            <button class="map-monument flex w-full items-center gap-1.5 px-3 py-1 text-left" @click="focusMonument(entry.monument)">
              <MapPin :size="11" class="shrink-0 text-sky-300/80" />
              <span class="truncate">{{ entry.monument.label }}</span>
              <span class="ml-auto shrink-0 font-mono text-[10px] text-white/40">{{ entry.grid }}</span>
            </button>
          </li>
          <li v-if="monumentList.length === 0" class="px-3 py-1 text-white/40">No match</li>
        </ul>
      </template>
    </div>
    </div>

    <!-- Settings -->
    <div class="absolute right-3 top-3 flex flex-col items-end gap-2">
      <div class="flex items-center gap-2">
        <button class="map-panel flex items-center gap-1.5 !py-1.5" :class="{ 'map-toggle-on': walking }" :disabled="!!webglError" :title="walking ? 'Back to the map view (V)' : 'Walk around in first person (V)'" @click="toggleWalking">
          <PersonStanding :size="14" />
          <span>{{ walking ? 'Walking' : 'Walk' }}</span>
        </button>
        <button class="map-panel flex items-center !px-2 !py-1.5" :title="fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'" @click="toggleFullscreen">
          <Minimize2 v-if="fullscreen" :size="14" />
          <Maximize2 v-else :size="14" />
        </button>
        <button class="map-panel flex items-center gap-1.5 !py-1.5" @click="showSettings = !showSettings">
          <Settings2 :size="14" />
          <span>View</span>
        </button>
      </div>
      <div v-if="showSettings" class="map-panel w-72 space-y-3">
        <section>
          <div class="map-heading">Rust client bundles</div>
          <div v-if="library" class="text-white/70">
            <div class="truncate">{{ libraryName }} · {{ library.bundles }} bundles</div>
            <div class="text-white/45">Unity {{ library.unityRevision }} · {{ library.prefabCount.toLocaleString() }} prefabs</div>
            <div class="mt-1.5 flex gap-1.5">
              <button class="map-button" @click="pickFolder"><FolderOpen :size="12" /> Change</button>
              <button class="map-button" @click="unloadFolder"><X :size="12" /> Unload</button>
            </div>
          </div>
          <div v-else-if="libraryLoading" class="flex items-center gap-1.5 text-white/70"><Loader2 :size="12" class="animate-spin" /> {{ libraryLoading }}</div>
          <div v-else class="flex flex-wrap gap-1.5">
            <button v-if="remembered" class="map-button" @click="reconnectFolder"><RotateCw :size="12" /> Reopen “{{ remembered.name }}”</button>
            <button class="map-button" @click="pickFolder"><FolderOpen :size="12" /> Select Bundles folder</button>
          </div>
          <div v-if="libraryError" class="mt-1 text-red-300">{{ libraryError }}</div>
          <div v-if="!library && !libraryLoading" class="mt-1 text-white/40">e.g. Steam/steamapps/common/Rust/Bundles</div>
          <input ref="folderInput" type="file" class="hidden" webkitdirectory multiple @change="onFolderInput" />
        </section>

        <section class="space-y-1.5">
          <div class="map-heading">Rendering</div>
          <label class="map-row"><input type="checkbox" v-model="settings.shadows" /> Shadows</label>
          <label class="map-row"><input type="checkbox" v-model="settings.grass" /> Grass</label>
          <label class="map-row"><input type="checkbox" v-model="settings.postProcessing" /> Post-processing</label>
          <label class="map-row"><input type="checkbox" v-model="settings.volumetricFog" /> Volumetric fog</label>
          <label class="map-row justify-between">
            <span>Fog {{ Math.round(settings.fog * 100) }}%</span>
            <input type="range" min="0" max="2" step="0.05" v-model.number="settings.fog" class="w-28" />
          </label>
          <label class="map-row"><input type="checkbox" v-model="settings.labels" /> Monument markers</label>
          <label class="map-row justify-between">
            <span>Object detail</span>
            <input type="range" min="0.4" max="2.5" step="0.1" v-model.number="settings.detail" class="w-28" />
          </label>
          <label class="map-row justify-between">
            <span>View distance {{ (settings.viewDistance / 1000).toFixed(1) }} km</span>
            <input type="range" min="500" max="8000" step="250" v-model.number="settings.viewDistance" class="w-28" />
          </label>
          <label class="map-row justify-between">
            <span>Texture size</span>
            <select v-model.number="settings.textureSize" class="map-select">
              <option :value="256">256</option>
              <option :value="512">512</option>
              <option :value="1024">1024</option>
              <option :value="2048">2048</option>
            </select>
          </label>
        </section>

        <section class="space-y-1.5">
          <div class="map-heading">Time of day</div>
          <label class="map-row" :class="{ 'opacity-50': pluginMissing }">
            <input type="checkbox" v-model="settings.followServerTime" :disabled="pluginMissing" />
            Server time<span v-if="serverHour !== null && settings.followServerTime" class="text-white/50">({{ formatHour(serverHour) }})</span>
          </label>
          <label v-if="!settings.followServerTime || pluginMissing" class="map-row justify-between">
            <span>{{ formatHour(settings.hour) }}</span>
            <input type="range" min="0" max="23.99" step="0.05" v-model.number="settings.hour" class="w-40" @input="settings.followServerTime = false" />
          </label>
        </section>
      </div>
    </div>

    <!-- Stats and controls -->
    <div class="pointer-events-none absolute bottom-3 left-3 select-none space-y-0.5 text-[11px] text-white/55">
      <div>
        {{ stats.fps }} FPS · {{ stats.calls.toLocaleString() }} draws · {{ (stats.triangles / 1e6).toFixed(2) }}M tris
        <template v-if="stats.props.instances || stats.props.staticGroups"> · {{ stats.props.instances.toLocaleString() }} instances · {{ stats.props.staticGroups.toLocaleString() }} merged</template>
        <template v-if="stats.grass.instances"> · {{ stats.grass.instances.toLocaleString() }} grass</template>
      </div>
      <div v-if="frameLine">
        {{ frameLine }} · streaming {{ stats.work }} ms<template v-if="stats.queued"> · {{ stats.queued.toLocaleString() }} queued</template>
      </div>
      <div v-if="worstLine" class="flex items-center gap-2">
        <span :class="{ 'text-amber-300/80': stats.profile.worst && stats.profile.worst.interval > 50 }">{{ worstLine }}</span>
        <button class="pointer-events-auto rounded border border-white/15 px-1.5 text-white/60 hover:bg-white/10" title="Copy the last 20 seconds of frame timings" @click="copyProfile">{{ copied ? 'Copied' : 'Copy profile' }}</button>
      </div>
      <div v-if="walking" class="text-white/40">Mouse look · WASD walk · Shift run · Space jump · Esc release mouse · V back to map · F fullscreen</div>
      <div v-else class="text-white/40">Left drag pan · Right drag rotate · Wheel zoom · WASD / QE move · Shift faster · V walk · F fullscreen</div>
    </div>

    <!-- First person: crosshair while the mouse is captured, a hint when it isn't. -->
    <template v-if="walking">
      <div v-if="pointerLocked" class="pointer-events-none absolute left-1/2 top-1/2 z-10 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"></div>
      <div v-else class="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 select-none rounded-md bg-black/55 px-3 py-1.5 text-xs text-white/85">Click to look around · V to go back to the map</div>
    </template>

    <div v-if="webglError" class="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">{{ webglError }}</div>
  </div>
</template>

<style scoped>
.map-toggle-on {
  background: rgba(56, 189, 248, 0.25);
  border-color: rgba(56, 189, 248, 0.5);
}
.map-viewer-cover {
  position: fixed;
  inset: 0;
  z-index: 100;
  height: 100dvh;
}
.map-panel {
  border-radius: 0.6rem;
  border: 1px solid rgb(255 255 255 / 0.1);
  background: rgb(10 12 16 / 0.72);
  padding: 0.5rem 0.75rem;
  font-size: 12px;
  color: rgb(255 255 255 / 0.85);
  backdrop-filter: blur(6px);
  user-select: none;
}
.map-heading {
  margin-bottom: 0.3rem;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: rgb(255 255 255 / 0.45);
}
.map-row {
  display: flex;
  cursor: pointer;
  align-items: center;
  gap: 0.5rem;
}
.map-button {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border-radius: 0.4rem;
  border: 1px solid rgb(255 255 255 / 0.14);
  background: rgb(255 255 255 / 0.06);
  padding: 0.2rem 0.5rem;
  color: rgb(255 255 255 / 0.85);
}
.map-button:hover {
  background: rgb(255 255 255 / 0.14);
}
.map-select {
  border-radius: 0.3rem;
  border: 1px solid rgb(255 255 255 / 0.14);
  background: rgb(20 22 28);
  padding: 0 0.3rem;
  color: rgb(255 255 255 / 0.85);
}
.map-search {
  border-radius: 0.3rem;
  border: 1px solid rgb(255 255 255 / 0.14);
  background: rgb(20 22 28);
  padding: 0.1rem 0.4rem;
  color: rgb(255 255 255 / 0.85);
  outline: none;
}
.map-monument:hover {
  background: rgb(30 110 170 / 0.45);
}
code {
  font-size: 11px;
}
.map-load {
  box-shadow: 0 12px 40px rgb(0 0 0 / 0.45);
}
.map-load-indeterminate {
  animation: map-load-slide 1.2s ease-in-out infinite;
}
@keyframes map-load-slide {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(300%);
  }
}
</style>
