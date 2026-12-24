<script setup lang="ts">
import { Brush, Cable, CircleCheck, FolderOpen, Footprints, GraduationCap, Keyboard, ListChecks, Magnet, MapIcon, Maximize, PanelsTopLeft, Search, MousePointer2, Move3d, Package, SlidersHorizontal, Redo2, Rotate3d, Route, Ruler, Save, Scale3d, Shovel, TriangleAlert, Undo2, X } from '@lucide/vue'
import { type Component, computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { Thumbnails } from '../asset-explorer/thumbnails'
import { giveKeysBack, takeKeys } from '../control-panel/map3d/browser-keys'
import ClothingPanel from '../control-panel/map3d/ClothingPanel.vue'
import Compass from '../control-panel/map3d/Compass.vue'
import HeadingStrip from '../control-panel/map3d/HeadingStrip.vue'
import MapNote from '../control-panel/map3d/MapNote.vue'
import WalkSight from '../control-panel/map3d/WalkSight.vue'
import type { PlayerState } from '../control-panel/map3d/render/player'
import { gridSquare } from '../control-panel/map3d/world/places'
import FolderPicker from '../rust-files/FolderPicker.vue'
import { needsPlainPicker, setPlainPicker } from '../rust-files/plain-picker'
import { useRustFiles } from '../rust-files/use-rust-files'
import { saveSettings } from '../control-panel/map3d/settings'
import { openPalette } from '../../lib/palette'
import { MapCheck } from './check/checker'
import CheckPanel from './check/CheckPanel.vue'
import { Editor, editorKey, type ToolId } from './editor'
import { createFile, readFile, reopenVersion, withKeeper, type OpenedMap, type WorldSource } from './format/files'
import { type FileHandle, mayWrite, readHandle, timeOf } from './format/file-handle'
import type { Version } from './format/kept-maps'
import type { MakingProgress } from './format/worker'
import type { WorldFile } from './format/world-file'
import { stampsAhead } from './generate/stamps'
import type { WorldParts } from './generate/world'
import { Guide } from './guide/guide'
import GuideLayer from './guide/GuideLayer.vue'
import { lessonFor } from './guide/lessons'
import { canDownload, desktopApp, DOWNLOAD } from './model/desktop'
import { MapDocument, type MapPathItem } from './model/document'
import { dropOldDraft, lastKept, openOldDraft } from './model/draft'
import { isOnZones, onZoneKey } from './model/zone-actions'
import { useKeptViews } from './model/kept-views'
import { keepLastPicture, type MapHandle, rememberMap } from './model/recent'
import { nextMapName } from './model/next-name'
import { loadSession, restoreSession } from './model/session'
import type { EditorView } from './render/view'
import { type LandPicture, pictureOf } from './terrain/land-picture'
import type { LandOptions } from './terrain/landscape'
import { addActions } from './ui/actions'
import CommandPalette from './ui/CommandPalette.vue'
import type { Command } from './ui/commands'
import GraphicsPanel from './ui/GraphicsPanel.vue'
import DockWindow from './ui/DockWindow.vue'
import KeysPanel from './ui/KeysPanel.vue'
import LogicPanel from './ui/LogicPanel.vue'
import MapPanel from './ui/MapPanel.vue'
import MenuBar, { type MenuItem } from './ui/MenuBar.vue'
import ContextMenu from './ui/ContextMenu.vue'
import MeasurePanel from './ui/MeasurePanel.vue'
import ObjectsPanel from './ui/ObjectsPanel.vue'
import PaintPanel from './ui/PaintPanel.vue'
import PathsPanel from './ui/PathsPanel.vue'
import PlacePanel from './ui/PlacePanel.vue'
import PrefabsPanel from './ui/PrefabsPanel.vue'
import PropertiesPanel from './ui/PropertiesPanel.vue'
import QuickPrefab from './ui/QuickPrefab.vue'
import SculptPanel from './ui/SculptPanel.vue'
import SelectPanel from './ui/SelectPanel.vue'
import StartScreen from './ui/StartScreen.vue'
import ToolTips from './ui/ToolTips.vue'
import { useKeeping } from './ui/use-keeping'
import { useWindow } from './ui/use-window'
import VersionsWindow from './ui/VersionsWindow.vue'
import { type WindowId, Workspace } from './ui/workspace'

const editor = new Editor()
provide(editorKey, editor)
const { document, tool, spot, place, gizmo, snap } = editor
const files = useRustFiles(30_000)
const { client, library, step } = files

const root = useTemplateRef('root')
const canvas = useTemplateRef('canvas')
const compass = useTemplateRef('compass')
const strip = useTemplateRef('strip')
const thumbnails = shallowRef<Thumbnails | null>(null)
const isStarting = ref(true)
const busy = ref<{ text: string; part: number } | null>(null)
const problem = ref('')
const loading = ref({ text: '', part: 0 })
const graphics = ref<'fine' | 'missing' | 'lost'>('fine')
const showsFiles = ref(false)
const isWalking = ref(false)
const isNoclip = ref(false)
const player = ref<PlayerState>('none')
/** What E does while walking. */
const prompt = ref('')
const walk = (isOn: boolean) => view?.walk(isOn)
/** Not deep: it's a whole 3D scene. */
let view: EditorView | null = null
let isGone = false

const TOOLS: { id: ToolId; name: string; key: string; about: string; icon: Component; panel: Component }[] = [
  { id: 'select', name: 'Select', key: 'V', about: 'Select, move, turn and scale things', icon: MousePointer2, panel: SelectPanel },
  { id: 'place', name: 'Place', key: 'P', about: 'Put prefabs on the map', icon: Package, panel: PlacePanel },
  { id: 'sculpt', name: 'Shape', key: 'T', about: 'Raise, lower and smooth the land', icon: Shovel, panel: SculptPanel },
  { id: 'paint', name: 'Paint', key: 'B', about: 'Paint ground, biomes, topology and water', icon: Brush, panel: PaintPanel },
  { id: 'paths', name: 'Roads', key: 'L', about: 'Draw roads, rivers and train tracks', icon: Route, panel: PathsPanel },
  { id: 'logic', name: 'Logic', key: 'I', about: 'Ship and Bradley routes, wires, loot, shops, zones and rules', icon: Cable, panel: LogicPanel },
  { id: 'measure', name: 'Measure', key: 'D', about: 'Measure how far, how much higher and how steep', icon: Ruler, panel: MeasurePanel },
]
const current = computed(() => TOOLS.find((x) => x.id === tool.value)!)

// ---------- Windows ----------

const workspace = new Workspace()
const { center, splits, target } = workspace
const layer = useTemplateRef('layer')
const WINDOWS: { id: WindowId; name: string; key?: string }[] = [
  { id: 'objects', name: 'Hierarchy', key: 'H' },
  { id: 'prefabs', name: 'Prefabs', key: 'O' },
  { id: 'tool', name: 'Tool settings', key: 'K' },
  { id: 'properties', name: 'Properties', key: 'U' },
  { id: 'map', name: 'Map settings', key: 'M' },
  { id: 'graphics', name: 'Settings', key: ',' },
  { id: 'clothes', name: 'Clothes', key: 'C' },
  { id: 'keys', name: 'Keys', key: '?' },
  { id: 'check', name: 'Map check' },
]
/** With Shift, what is shown. */
const VIEWS: { id: 'grid' | 'contours' | 'labels' | 'zones'; name: string; key: string }[] = [
  { id: 'grid', name: 'Map squares', key: 'S' },
  { id: 'contours', name: 'Height lines', key: 'H' },
  { id: 'labels', name: 'Monument names', key: 'N' },
  { id: 'zones', name: 'Volumes and triggers', key: 'V' },
]
const GIZMOS = [
  { id: 'move', name: 'Move', key: 'W', icon: Move3d },
  { id: 'turn', name: 'Turn', key: 'E', icon: Rotate3d },
  { id: 'scale', name: 'Scale', key: 'R', icon: Scale3d },
] as const

const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ contentRect }]) => Object.assign(workspace.area, { width: contentRect.width, height: contentRect.height }))

function split(event: PointerEvent, { side, above, below }: (typeof splits.value)[number]) {
  const line = event.currentTarget as HTMLElement
  const area = layer.value!.getBoundingClientRect()
  line.setPointerCapture(event.pointerId)
  line.onpointermove = (e) => (above && below ? workspace.split(above, below, e.clientX - area.left, e.clientY - area.top) : workspace.resizeSide(side, e.clientX - area.left, e.clientY - area.top))
  line.onpointerup = line.onpointercancel = () => (line.onpointermove = null)
}

/** Lessons and tips, the search, and what looks for mistakes in the map. */
const guide = new Guide(editor, workspace, () => view, () => (showsFiles.value = true))
guide.tips.onSettings = () => workspace.open('graphics')
const check = new MapCheck(editor)
const isSearching = ref(false)
addActions(editor, guide)
editor.commands.add(
  ...TOOLS.map((x): Command => ({ id: `tool-${x.id}`, name: x.name, kind: 'Tool', key: x.key, about: `${x.about}.`, icon: x.icon, run: () => (tool.value = x.id) })),
  { id: 'check', name: 'Check the map', kind: 'File', menu: 'File', icon: ListChecks, words: 'errors problems validate test', about: 'Finds what would go wrong on a server.', run: () => (workspace.open('check'), check.start()) },
  ...('desktop' in window ? [] : [{ id: 'site', name: 'Search all of the Carbon site', kind: 'Help', words: 'docs documentation', run: () => openPalette() }])
)

// There is nothing to place without the list to pick from.
watch(tool, (value) => value === 'place' && !place.path && !place.custom && !place.isScatter && !workspace.isNarrow.value && workspace.open('prefabs'))
// Phones show one window at a time, and that one says what the tool can do.
watch(tool, () => workspace.isNarrow.value && !workspace.isHidden.value && workspace.get('tool').isOpen && workspace.open('tool'))

// ---------- The 3D view ----------

async function draw() {
  if (view) return true
  const context = window.document.createElement('canvas').getContext('webgl2')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  if (!context) {
    graphics.value = 'missing'
    return false
  }
  const { EditorView } = await import('./render/view')
  if (isGone) return false
  view = new EditorView(canvas.value!, editor, {
    onLoad: (text, part) => (loading.value = { text, part }),
    onProblem: (text) => (problem.value = text),
    onLost: () => (graphics.value = 'lost'),
    onTurn: (heading, pitch) => {
      compass.value?.turn(heading, pitch)
      strip.value?.turn(heading)
    },
    onWalk: (isOn) => (isWalking.value = isOn),
    onNoclip: (isOn) => (isNoclip.value = isOn),
    onPlayer: (state) => (player.value = state),
    onAim: (text) => (prompt.value = text),
    onPace: (pace) => mapNote.value?.show(`Flying speed ${Math.round(pace * 100)}%`),
  })
  return true
}

// ---------- The game's files ----------

watch(library, async (value) => {
  thumbnails.value?.dispose()
  thumbnails.value = null
  editor.prefabs.clear()
  editor.client.value = null
  const from = client.value
  if (!value || !from) return
  try {
    const catalog = await from.catalog()
    await editor.prefabs.setPaths(catalog.paths.prefab)
    if (from !== client.value) return
    thumbnails.value = new Thumbnails(from)
    editor.client.value = from
    showsFiles.value = false
    void view?.loadAssets()
    // A new world needs the game's rules, and they take seconds to read. Whoever is still on the start screen may want one next.
    setTimeout(() => {
      if (from === client.value && isStarting.value && !document.value && !busy.value) from.worldRules().catch(() => {})
    }, 1500)
  } catch (ex) {
    problem.value = `Rust’s prefabs couldn’t be listed. ${(ex as Error).message}`
  }
}, { immediate: true })

watch(editor.graphics, saveSettings)

// ---------- Opening and saving ----------

const TYPES = [{ description: 'Rust map', accept: { 'application/octet-stream': ['.map'] } }]
/** Cells along each side of the picture that is kept of a map. */
const SEEN = 128
const lookAt = (map: MapDocument) => void keepLastPicture(pictureOf(map.grids, map.size, SEEN), map.size)
const keeping = useKeeping(editor, () => view?.pose ?? null, lookAt)
const { problem: keepProblem, note } = keeping
const isSaving = ref(false)
/** How much of the file is written, from 0 to 1. */
const savedPart = ref(0)
/** The earlier versions of the open map, and the other maps in this browser. */
const showsVersions = ref(false)
const savedNote = ref('')

const mayLeave = () => !document.value?.isChanged.value || confirm('The open map has changes that aren’t in its file yet. Go on without them?')

const start = useTemplateRef('start')

/** Opens a map in the editor. With a version it goes on where that was left. */
async function show(file: WorldFile | OpenedMap, name: string, place: { handle: FileHandle | null; fileTime?: number } = { handle: null }, version?: Version) {
  // The land and the picture of it are worked out at the same time.
  const { keeper } = 'keeper' in file ? file : await withKeeper(file)
  const ready = keeper.pictures(view?.splats ?? null)
  ready.catch(() => {})
  await start.value?.handOver()
  await keeping.leave()
  if (!(await draw())) return keeper.dispose(), null
  const next = new MapDocument(file, name)
  if (version) {
    next.id = version.map
    // Going back gives other lists than the ones the numbers of the session count in.
    next.revision.value = version.isLast ? version.revision : Date.now()
    next.isTouched = version.isTouched
    if (version.isChanged || !version.isLast) next.markUnsaved()
  } else next.unsaved.lists = true
  next.beside = { keeper, pictures: await ready }
  next.listen({ onItems: note, onGrid: note })
  watch(next.name, () => {
    next.unsaved.lists = true
    note()
  })
  editor.setDocument(next)
  keeping.begin(keeper, place, version ? 'work' : place.handle || place.fileTime ? 'opened' : 'work')
  if (view) view.scene.isResting = false
  await nextTick()
  // The start screen goes once there is a first picture of the map below it. Behind other windows none is drawn, so not forever.
  if (start.value) await Promise.race([new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))), new Promise((resolve) => setTimeout(resolve, 500))])
  isStarting.value = false
  busy.value = null
  return next
}

async function attempt(text: string, run: () => Promise<void>) {
  busy.value = { text, part: 0 }
  problem.value = ''
  try {
    await run()
  } catch (ex) {
    if (!(ex instanceof DOMException && ex.name === 'AbortError')) problem.value = ex instanceof Error ? ex.message : String(ex)
  }
  busy.value = null
  if (isStarting.value) void start.value?.comeBack()
}

/** What there is of the world that is being made, for the model on the start screen. */
const making = shallowRef<MakingProgress | null>(null)
let stop: AbortController | null = null

const create = (options: LandOptions, parts: WorldParts | null) => mayLeave() && attempt('Making the land', async () => {
  stop = new AbortController()
  try {
    const from = editor.client.value
    let world: WorldSource | undefined
    if (parts && from) {
      busy.value = { text: 'Reading the game’s rules for its worlds', part: 0 }
      const rules = await from.worldRules()
      stop.signal.throwIfAborted()
      world = { parts, rules, stampOf: stampsAhead(parts, rules, options.size, (path) => from.stamp(path), stop.signal) }
      busy.value = { text: 'Making the land', part: 0 }
    }
    await showNew(await createFile(options, onMaking, world, stop.signal))
  } finally {
    making.value = stop = null
  }
})

function onMaking(progress: MakingProgress) {
  if (busy.value) busy.value = { text: progress.text ?? busy.value.text, part: progress.part }
  making.value = progress
}

async function showNew(file: WorldFile | OpenedMap) {
  await show(file, 'New map')
}

/** The file picker closed without a map. Chrome won't open anything in Program Files with it, and reports that as a cancel. */
const isRefused = ref(false)
/** The browser's own picker refused a map before, so the <input> is asked right away. */
const isPlain = ref(false)
onMounted(() => (isPlain.value = !!needsPlainPicker('map')))

const open = (picked: File | null, isFromInput = false, known: FileHandle | MapHandle | null = null) => mayLeave() && attempt('Reading the map', async () => {
  isRefused.value = false
  let from = picked
  let next = known as FileHandle | null
  let land: LandPicture | null = null
  if (!from && !next) {
    try {
      ;[next] = await (window as unknown as { showOpenFilePicker(options: object): Promise<FileHandle[]> }).showOpenFilePicker({ types: TYPES })
    } catch (ex) {
      isRefused.value = ex instanceof DOMException && ex.name === 'AbortError'
      throw ex
    }
  }
  from ??= await readHandle(next!)
  try {
    const file = await readFile(from, (progress) => {
      land = progress.picture ?? land
      onMaking(progress)
    })
    if ((next && !known) || (isFromInput && 'showOpenFilePicker' in window)) setPlainPicker('map', (isPlain.value = !next))
    const map = await show(file, from.name.replace(/\.map$/i, ''), { handle: next, fileTime: from.lastModified })
    if (next && 'isInApp' in next) return
    desktopApp()?.noteFile(from)
    if (map && next) void rememberMap(next, { name: map.name.value, size: map.size, objects: file.objects.count }, land)
  } finally {
    making.value = null
  }
})

/** Opens a version out of the browser: the map that was open last, the way it was left, unless another one is asked for. */
async function reopenKept(version: Version) {
  const map = await show(await reopenVersion(version.id, onMaking), version.name, { handle: (version.handle as FileHandle | undefined) ?? null, fileTime: version.fileTime }, version)
  making.value = null
  const session = loadSession()
  if (!map) return
  if (!version.isLast) return keeping.wentBack()
  if (session?.id !== map.id) return
  restoreSession(editor, map, session)
  // The view gets to know of the map first, and looks at all of it.
  await nextTick()
  if (view && session.camera) view.pose = session.camera
}

const resume = (isAsked = true) => mayLeave() && attempt('Reading the map', async () => {
  const version = await lastKept()
  if (version) return reopenKept(version)
  const old = await openOldDraft()
  if (old) {
    const map = await show(old.file, old.name, { handle: (old.handle as FileHandle | undefined) ?? null })
    if (map && old.isChanged !== false) map.markUnsaved()
    await keeping.keep()
    if (!keepProblem.value) void dropOldDraft()
  } else if (isAsked) throw new Error('The map kept in this browser can’t be read anymore.')
})

useWindow(editor, () => (isSaving.value ? savedPart.value : busy.value ? making.value?.part ?? busy.value.part : null),  openForApp)

/** A map opened outside of the page may come while another one is still being opened. */
async function openForApp(file: FileHandle) {
  while (busy.value) await new Promise((resolve) => setTimeout(resolve, 100))
  void open(null, false, file)
}

/** Nothing is lost by this: the map as it is now becomes an earlier version itself. */
function openVersion(version: Version) {
  showsVersions.value = false
  return attempt('Reading the map', async () => {
    await reopenKept(version)
    // So it is this one that opens after a reload.
    if (version.isLast && document.value) document.value.unsaved.lists = true
  })
}

/** Until it's known whether there is a map to go on with. */
const isReopening = ref(true)
const TRIES = 'map-editor-tries'
async function reopen() {
  try {
    // A map that takes the page down with it is only opened again when asked for.
    const tries = Number(sessionStorage.getItem(TRIES) ?? 0)
    sessionStorage.setItem(TRIES, String(tries + 1))
    if (tries < 2 && !desktopApp()?.isOpening()) await resume(false)
    if (document.value) setTimeout(() => sessionStorage.removeItem(TRIES), 5000)
    else sessionStorage.removeItem(TRIES)
  } catch {
    // Without storage there is nothing to go on with.
  }
  isReopening.value = false
}

async function save(isNew = false) {
  const map = document.value
  if (!map || isSaving.value) return
  isSaving.value = true
  problem.value = ''
  savedNote.value = ''
  try {
    const canPick = 'showSaveFilePicker' in window
    const name = `${map.name.value.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'map'}.map`
    let { handle, fileTime } = keeping.place
    const isOther = canPick && (isNew || !handle)
    // Asked first: the browser only allows it right after a click.
    if (isOther) handle = await (window as unknown as { showSaveFilePicker(options: object): Promise<FileHandle> }).showSaveFilePicker({ suggestedName: isNew && handle?.name ? nextMapName(handle.name) : name, types: TYPES })
    // After a reload the browser asks once more.
    if (handle && !(await mayWrite(handle))) throw new Error('The browser needs your permission to write the file.')
    if (handle && !isOther && fileTime && (await timeOf(handle).catch(() => fileTime)) !== fileTime && !confirm(`Something else changed ${handle.name} since you opened it. Write over that?`)) return
    map.commit()
    const { newest } = map
    const keeper = keeping.keeper!
    await keeper.sync(map)
    const { size, file, time } = await keeper.save(handle, (part) => (savedPart.value = part))
    if (file) {
      const url = URL.createObjectURL(file)
      Object.assign(window.document.createElement('a'), { href: url, download: name }).click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }
    // What was done while it was written isn't in the file.
    map.markSaved(newest)
    keeping.placed({ handle, fileTime: time })
    if (isOther && handle) void readHandle(handle).then((x) => desktopApp()?.noteFile(x), () => {})
    if (handle && !('isInApp' in handle)) void rememberMap(handle, { name: map.name.value, size: map.size, objects: map.objects.size }, pictureOf(map.grids, map.size, SEEN))
    guide.saved()
    check.glance()
    savedNote.value = `Saved, ${(size / 1048576).toFixed(1)} MB`
    setTimeout(() => (savedNote.value = ''), 5000)
  } catch (ex) {
    if (!(ex instanceof DOMException && ex.name === 'AbortError')) problem.value = `The map couldn’t be saved. ${(ex as Error).message}`
  } finally {
    isSaving.value = false
    savedPart.value = 0
  }
}

watch(isStarting, (isOn) => {
  if (view) view.scene.isResting = isOn
  if (isOn && document.value) lookAt(document.value)
})

// ---------- Keys ----------

const isField = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !/^(range|checkbox)$/.test((target as HTMLInputElement).type)))

/** The same letters as in Unity. The numbers do it too. */
const HANDLE_KEYS: Record<string, 'move' | 'turn' | 'scale' | undefined> = { KeyW: 'move', KeyE: 'turn', KeyR: 'scale', Digit1: 'move', Digit2: 'turn', Digit3: 'scale' }

const isFull = ref(false)

async function toggleFull() {
  if (window.document.fullscreenElement) await window.document.exitFullscreen()
  else await root.value?.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => (problem.value = 'The browser doesn’t allow fullscreen here.'))
}

function onFullscreen() {
  isFull.value = !!root.value && window.document.fullscreenElement === root.value
  // Escape has its own uses here. Held down, it still leaves.
  if (isFull.value) takeKeys(['KeyW', 'KeyN', 'KeyT', 'Escape'])
  else giveKeysBack()
}

const seeAll = () => view?.seeAll()

function breakApart() {
  tool.value = 'select'
  workspace.open('properties')
  void editor.startBreak()
}

/** Tunnels and rooms as dark as in the game, or bright to work in. */
const toggleDark = () => (editor.graphics.environmentVolumes = !editor.graphics.environmentVolumes)

const mapNote = useTemplateRef('mapNote')
const { kept, free, keep: keepAs } = useKeptViews(document)

function keepView(number: number) {
  if (!view) return
  keepAs(number, view.pose)
  mapNote.value?.show(`View ${number} is kept. Shift ${number} goes back to it`, 2600)
}

function goToView(number: number) {
  if (kept.value[number]) view?.goTo(kept.value[number])
  else mapNote.value?.show(`No view ${number} yet. Ctrl Shift ${number} keeps this one`, 2600)
}

/** Shift and a letter, for what is shown. Gives whether it was one of them. */
function onShifted(code: string) {
  const found = VIEWS.find((x) => code === `Key${x.key}`)
  if (found) editor.view[found.id] = !editor.view[found.id]
  else if (code === 'KeyD') toggleDark()
  else if (/^Digit[1-9]$/.test(code)) goToView(Number(code.at(-1)))
  else if (code === 'KeyP') findPrefab()
  else if (code === 'KeyA' && editor.selected.value.length) editor.selectSame()
  else return false
  return true
}

/** Alt and a letter, for what is hidden or locked. */
function onAlt(event: KeyboardEvent) {
  if (event.code === 'KeyH') event.shiftKey ? editor.show(editor.hidden.value) : editor.hide()
  else if (event.code === 'KeyL') event.shiftKey ? editor.unlock(editor.locked.value) : editor.lock()
  else if (event.code === 'KeyI') editor.showOnly()
  else return false
  return true
}

const findPrefab = (use: 'place' | 'replace' = 'place') => editor.prefabs.isKnown.value && (editor.quick.value = { use, at: null })

/** Lets go of one thing after the other, up to the tool itself. */
function letGoOfPrefab() {
  if (!place.isScatter && (place.path || place.custom)) Object.assign(place, { path: '', custom: null })
  else tool.value = 'select'
}

function letGoOfTape() {
  if (editor.measured.value.length) editor.measured.value = []
  else tool.value = 'select'
}

/** For the objects that are selected, or the points of a road. */
function setHandle(id: 'move' | 'turn' | 'scale') {
  editor.gizmo.value = id
  if (!editor.nodes.value.size) tool.value = 'select'
}

const isOnMap = ({ target }: Event) => target === window.document.body || !!canvas.value?.contains(target as Node)

/** With the keyboard from the bar at the top through all windows to the map. */
function nextWindow(by: number) {
  const parts = [...root.value!.querySelectorAll<HTMLElement>('.top, .dock-window, .canvas canvas')]
  const at = parts.findIndex((x) => x.contains(window.document.activeElement))
  const next = parts[(Math.max(at, by < 0 ? 0 : -1) + by + parts.length) % parts.length]
  const first = next.matches('canvas') ? next : next.querySelector<HTMLElement>(':scope > .content :is(button, input, select, a, [tabindex="0"]):not(:disabled)') ?? next.querySelector<HTMLElement>('button')
  first?.focus()
}

function onKey(event: KeyboardEvent) {
  const map = document.value
  // These only get here in fullscreen, and would close the page or open another one.
  if (isFull.value && (event.ctrlKey || event.metaKey) && /^Key[WNT]$/.test(event.code)) event.preventDefault()
  if (event.key === 'F11') {
    event.preventDefault()
    return event.repeat ? undefined : void toggleFull()
  }
  if (!map || isStarting.value || isSearching.value || showsVersions.value) return
  if (!isWalking.value && !view?.isFlying && (event.key === 'F1' || (event.code === 'KeyK' && (event.ctrlKey || event.metaKey) && !event.shiftKey) || event.key === 'F6')) {
    event.preventDefault()
    event.stopImmediatePropagation()
    return event.key === 'F6' ? nextWindow(event.shiftKey ? -1 : 1) : void (isSearching.value = true)
  }
  if (isField(event.target)) return
  // Else the browser goes to its menu when Alt comes up again.
  if (event.key === 'Alt') return event.preventDefault()
  if (view?.isFlying || (event.repeat && view?.isHeld(event.code))) return
  if (isWalking.value) {
    // Everything else moves who walks. With Ctrl held to crouch, letters would be shortcuts of the browser.
    if (event.ctrlKey || event.metaKey) event.preventDefault()
    if (event.repeat) return
    if (event.code === 'KeyE') view?.useDoor()
    // In a window it goes from one thing to the next, as everywhere. Shift is held to run.
    else if (event.code === 'Tab' && (!event.shiftKey || window.document.pointerLockElement) && isOnMap(event)) {
      workspace.toggle('clothes')
      if (workspace.get('clothes').isOpen) view?.freeMouse()
    }
    else if (event.key === 'Escape' || event.code === 'KeyG') walk(false)
    else return
    event.preventDefault()
    return event.stopImmediatePropagation()
  }
  if (view?.typeWhileDragging(event)) {
    event.preventDefault()
    return event.stopImmediatePropagation()
  }
  // From a button it goes on to the next one, as everywhere.
  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && isOnMap(event)) workspace.isHidden.value = !workspace.isHidden.value
  // While zones are worked on, copying and deleting mean them.
  else if (!onZoneKey(editor, event) && !editor.commands.press(event)) return onOwnKey(event, map)
  event.preventDefault()
  event.stopImmediatePropagation()
}

function onOwnKey(event: KeyboardEvent, map: MapDocument) {
  const { route, logic, brush } = editor
  const isDrawing = route.isDrawing || logic.isDrawing
  let isDone = true
  if (event.ctrlKey || event.metaKey) {
    if (event.code === 'KeyZ') event.shiftKey ? map.redo() : (isDrawing && view?.undoPoint()) || map.undo()
    else if (event.code === 'KeyY') map.redo()
    else if (event.code === 'KeyS') void save(event.shiftKey)
    else if (event.code === 'KeyC' && !getSelection()?.toString()) editor.copy()
    else if (event.code === 'KeyX') (editor.copy(), editor.remove())
    else if (event.code === 'KeyV') ((tool.value = 'select'), editor.paste())
    else if (event.code === 'KeyD') editor.duplicate()
    else if (event.code === 'KeyB') editor.selected.value.length ? breakApart() : (isDone = false)
    else if (event.code === 'KeyO') isStarting.value = true
    else if (event.shiftKey && /^Digit[1-9]$/.test(event.code)) keepView(Number(event.code.at(-1)))
    else if (event.code === 'KeyG') event.shiftKey ? editor.ungroup() : editor.group()
    else if (event.code === 'KeyA' && tool.value === 'select') editor.selectAll()
    else if (event.code === 'KeyI') editor.invertSelection()
    else if (/^(Arrow|Page)/.test(event.code)) isDone = !!view?.nudge(event.code)
    else if (event.code === 'KeyA' && (route.key !== null || logic.key !== null)) editor.pickAllNodes()
    else isDone = false
  } else if (event.altKey) isDone = onAlt(event)
  else if (event.shiftKey && onShifted(event.code)) isDone = true
  else if (event.key === 'Escape') {
    if (view?.cancelBrush()) isDone = true
    else if (isDrawing) editor.cancelDrawing()
    else if (logic.from) logic.from = null
    else if (tool.value === 'place') letGoOfPrefab()
    else if (tool.value === 'measure') letGoOfTape()
    else if (editor.nodes.value.size) editor.nodes.value = new Set()
    else if (tool.value === 'paths') route.key = null
    else if (tool.value === 'logic') logic.key = null
    else if (editor.selected.value.length) editor.select([])
    // Nothing left to stop, so back to where most things start.
    else tool.value = 'select'
  } else if (event.key === 'Enter' && isDrawing) editor.finishDrawing()
  else if (event.key === 'Backspace' && isDrawing) view?.undoPoint()
  else if (event.key === 'Backspace' && tool.value === 'measure') editor.measured.value = editor.measured.value.slice(0, -1)
  else if ((event.key === 'Delete' || event.key === 'Backspace') && tool.value === 'select') editor.remove()
  else if ((event.key === 'Delete' || event.key === 'Backspace') && editor.nodes.value.size) editor.removeNodes()
  else if (event.key === 'End') editor.drop()
  else if (event.key === 'Home') seeAll()
  else if (event.key === '[') brush.radius = Math.max(1, Math.round(brush.radius * 0.85))
  else if (event.key === ']') brush.radius = Math.min(400, Math.ceil(brush.radius * 1.15))
  else if (event.code === 'KeyF') editor.focusSelection()
  else if (event.code === 'KeyG') walk(true)
  else if (event.code === 'KeyN') editor.snap.isOn = !editor.snap.isOn
  else if (event.code === 'KeyJ') snap.toObjects = !snap.toObjects
  else if (event.code === 'KeyR' && tool.value === 'place') place.turn = (place.turn + (event.shiftKey ? 345 : 15)) % 360
  else if (event.code === 'KeyR' && tool.value === 'sculpt' && editor.sculpt.mode === 'stamp') editor.stamp.turn = (editor.stamp.turn + (event.shiftKey ? 345 : 15)) % 360
  else if (HANDLE_KEYS[event.code]) setHandle(HANDLE_KEYS[event.code]!)
  else if (event.key === '?') workspace.toggle('keys')
  else {
    const shown = WINDOWS.find((x) => (x.key === ',' ? event.key === ',' : event.code === `Key${x.key}`))
    if (shown) workspace.toggle(shown.id)
    else isDone = false
  }
  if (!isDone) return
  event.preventDefault()
  // The camera and the site's search listen for some of the same keys.
  event.stopImmediatePropagation()
}

/** Pressed buttons would take the arrow keys and space from the map. */
function onPick() {
  const { activeElement } = window.document
  if (activeElement instanceof HTMLButtonElement && root.value?.contains(activeElement)) activeElement.blur()
}

// At once, as starting to walk picks a tool itself.
watch(tool, () => (editor.cancelDrawing(), walk(false)), { flush: 'sync' })

function fit(path: MapPathItem) {
  document.value!.edit('Fit the land', () => view!.fitLand(path))
}

async function onDrop(event: DragEvent) {
  const file = event.dataTransfer?.files[0]
  if (!file?.name.toLowerCase().endsWith('.map')) return
  // Has to be asked for before anything else happens. With it the map saves into the same file.
  const item = event.dataTransfer!.items[0] as DataTransferItem & { getAsFileSystemHandle?(): Promise<(FileHandle & { kind?: string }) | null> }
  const handle = await item.getAsFileSystemHandle?.().catch(() => null)
  void open(file, false, handle?.kind === 'file' ? handle : null)
}

onMounted(() => {
  addEventListener('keydown', onKey, true)
  window.document.addEventListener('fullscreenchange', onFullscreen)
  void reopen()
  observer?.observe(layer.value!)
})
onBeforeUnmount(() => {
  isGone = true
  guide.dispose()
  check.dispose()
  observer?.disconnect()
  removeEventListener('keydown', onKey, true)
  window.document.removeEventListener('fullscreenchange', onFullscreen)
  if (isFull.value) void window.document.exitFullscreen()
  giveKeysBack()
  thumbnails.value?.dispose()
  view?.dispose()
})

const menus = computed<{ name: string; items: MenuItem[] }[]>(() => {
  const map = document.value!
  const has = editor.selected.value.length > 0
  return [
    { name: 'File', items: [
      { name: 'New or open', key: 'Ctrl O', words: 'load import start screen', run: () => (isStarting.value = true) },
      { name: 'Save', key: 'Ctrl S', isOff: isSaving.value, starts: true, words: 'export download write file', run: () => void save() },
      { name: 'Save as', key: 'Ctrl Shift S', isOff: isSaving.value, run: () => void save(true) },
      { name: 'Earlier versions', words: 'history backup restore older recover', run: () => (showsVersions.value = true) },
      { name: 'Import or export heights', starts: true, words: 'height map heightmap png raw terrain', run: () => workspace.open('map') },
      { name: library.value ? 'Change Rust’s folder' : 'Open Rust’s folder', words: 'bundles models game files', run: () => (showsFiles.value = true) },
    ] },
    { name: 'Edit', items: [
      { name: map.undoName.value ? `Undo ${map.undoName.value.toLowerCase()}` : 'Undo', key: 'Ctrl Z', isOff: !map.undoName.value, run: () => map.undo() },
      { name: map.redoName.value ? `Redo ${map.redoName.value.toLowerCase()}` : 'Redo', key: 'Ctrl Y', isOff: !map.redoName.value, run: () => map.redo() },
      { name: 'Cut', key: 'Ctrl X', isOff: !has, starts: true, run: () => (editor.copy(), editor.remove()) },
      { name: 'Copy', key: 'Ctrl C', isOff: !has, run: () => editor.copy() },
      { name: 'Paste', key: 'Ctrl V', isOff: !editor.canPaste.value, run: () => ((tool.value = 'select'), editor.paste()) },
      { name: 'Duplicate', key: 'Ctrl D', isOff: !has, run: () => editor.duplicate() },
      { name: 'Delete', key: 'Del', isOff: !has, run: () => editor.remove() },
      { name: 'Select all', key: 'Ctrl A', starts: true, run: () => editor.selectAll() },
      { name: 'Select the others instead', key: 'Ctrl I', run: () => editor.invertSelection() },
      { name: 'Select all like it', key: 'Shift A', isOff: !has, run: () => editor.selectSame() },
      { name: 'Find a prefab to place', key: 'Shift P', isOff: !editor.prefabs.isKnown.value, run: () => findPrefab() },
      { name: 'Group', key: 'Ctrl G', starts: true, isOff: editor.selected.value.length < 2, run: () => editor.group() },
      { name: 'Ungroup', key: 'Ctrl Shift G', isOff: !editor.selected.value.some((x) => x.group !== undefined), run: () => editor.ungroup() },
      { name: 'Break apart', key: 'Ctrl B', isOff: !has || !editor.client.value, run: breakApart },
      { name: 'Drop to the ground', key: 'End', isOff: !has, run: () => editor.drop() },
      { name: 'Replace with another prefab', isOff: !has || !editor.prefabs.isKnown.value, run: () => findPrefab('replace') },
      { name: 'Hide', key: 'Alt H', isOff: !has, starts: true, run: () => editor.hide() },
      { name: 'Hide everything else', key: 'Alt I', isOff: !has, run: () => editor.showOnly() },
      { name: 'Show everything', key: 'Alt Shift H', isOff: !editor.hidden.value.size, run: () => editor.show(editor.hidden.value) },
      { name: 'Lock', key: 'Alt L', isOff: !has, run: () => editor.lock() },
      { name: 'Unlock everything', key: 'Alt Shift L', isOff: !editor.locked.value.size, run: () => editor.unlock(editor.locked.value) },
    ] },
    { name: 'View', items: [
      { name: 'Look at the selection', key: 'F', isOff: !has, run: () => editor.focusSelection() },
      { name: 'Walk around', key: 'G', isOff: isWalking.value, icon: Footprints, words: 'on foot first person player', run: () => walk(true) },
      { name: 'Whole map from above', key: 'Home', icon: MapIcon, words: 'zoom out overview top', run: seeAll },
      { name: 'Keep this view', key: `Ctrl Shift ${free.value}`, starts: true, run: () => keepView(free.value) },
      ...Object.keys(kept.value).map((x) => ({ name: `Go to view ${x}`, key: `Shift ${x}`, run: () => goToView(Number(x)) })),
      { name: 'Only the map', key: 'Tab', starts: true, isOn: workspace.isHidden.value, icon: PanelsTopLeft, words: 'hide windows focus mode', run: () => (workspace.isHidden.value = !workspace.isHidden.value) },
      { name: 'Fullscreen', key: 'F11', isOn: isFull.value, run: () => void toggleFull() },
      ...VIEWS.map((x, i) => ({ name: x.name, key: `Shift ${x.key}`, isOn: editor.view[x.id], starts: !i, run: () => (editor.view[x.id] = !editor.view[x.id]) })),
      { name: 'Dark tunnels and rooms', key: 'Shift D', isOn: editor.graphics.environmentVolumes, run: toggleDark },
      { name: 'Graphics and sound', key: ',', starts: true, words: 'settings options quality fps', run: () => workspace.open('graphics') },
    ] },
    { name: 'Windows', items: [
      ...WINDOWS.map((x) => ({ name: x.name, key: x.key, isOn: workspace.get(x.id).isOpen, run: () => workspace.toggle(x.id) })),
      { name: 'Put all windows back', starts: true, words: 'reset layout default', run: () => workspace.reset() },
    ] },
    { name: 'Help', items: [
      { name: 'Search everything', key: 'Ctrl K', run: () => (isSearching.value = true) },
      { name: 'Tutorial', starts: true, words: 'learn first steps start', run: () => guide.start('first') },
      ...(guide.kept.lesson && !guide.lesson.value ? [{ name: 'Go on where you left it', words: 'tutorial lesson resume', run: () => guide.resume() }] : []),
      { name: `Show me: ${current.value.name.toLowerCase()}`, run: () => guide.start(lessonFor(tool.value)!.id) },
      { name: 'Tips while you work', isOn: guide.tips.kept.isOn, run: () => guide.tips.toggle() },
      { name: 'Keys and shortcuts', key: '?', starts: true, icon: Keyboard, words: 'keyboard hotkeys', run: () => workspace.open('keys') },
      { name: 'Use a map on your server', href: '/owners/custom-maps' },
      ...(canDownload() ? [{ name: 'Get the app for Windows', href: DOWNLOAD, starts: true }] : []),
    ] },
  ]
})

/** With what other parts of the editor added. */
const allMenus = computed(() => menus.value.map(({ name, items }) => ({
  name,
  items: [...items, ...editor.commands.of(name).map((x, i): MenuItem => ({ name: x.name, key: x.key, isOff: x.isOff?.(), isOn: x.isOn?.(), starts: !i, href: x.href, run: x.run }))],
})))

/** For the search: everything in the menus, and what isn't in one. */
const searchable = computed<Command[]>(() => {
  // Some windows are in another menu too.
  const known = new Set(menus.value.flatMap(({ name, items }) => (name === 'Windows' ? [] : items.map((x) => x.key))))
  return [
    ...menus.value.flatMap(({ name: kind, items }) => items.filter((x) => kind !== 'Windows' || !x.key || !known.has(x.key)).map((x): Command => ({ id: `menu ${kind} ${x.name.replace(/^(Undo|Redo) .*/, '$1')}`, name: kind === 'Windows' && x.key !== undefined ? `${x.name} window` : x.name, kind, key: x.key, isOff: () => !!x.isOff, isOn: x.isOn === undefined ? undefined : () => !!x.isOn, icon: x.icon, words: x.words, href: x.href, run: x.run }))),
    ...editor.commands.all.value,
  ]
})

/** What the mouse does right now, along the bottom of the map. */
const hints = computed<[string, string][]>(() => {
  const { route, logic, sculpt, paint } = editor
  if (isNoclip.value) return [['W A S D', 'fly through anything'], ['Shift', 'faster'], ['Space', 'up'], ['C', 'slower'], ['L', 'light'], ['O', 'walk again'], ['Esc', 'stop walking']]
  if (isWalking.value) return [['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['C', 'crouch'], ['L', 'light'], ['E', 'open doors'], ['Tab', 'clothes'], ['O', 'noclip'], ['G', 'step out of the body']]
  if (logic.isDrawing && logic.tab === 'zones' && editor.zones.shape !== 'outline') return [['Drag', editor.zones.shape === 'sphere' ? 'from the middle outward' : 'from one corner to the other'], ['Esc', 'cancel']]
  if (route.isDrawing || logic.isDrawing) return [['Click', 'next point'], ['Backspace', 'one back'], ['Enter', 'finish'], ['Esc', 'cancel']]
  const look: [string, string] = ['Right button', 'look and fly with W A S D']
  if (tool.value === 'place') {
    if (place.isScatter) return place.mix.length || place.path || place.custom ? [['Drag', 'to scatter'], ['Ctrl drag', 'to erase'], ['[ ]', 'size'], ['Esc', 'stop'], look] : [['Click', 'prefabs in the Prefabs window to scatter them'], look]
    if (!place.path && !place.custom) return [['Drag', 'a prefab from below onto the map'], ['Shift P', 'find one by its name'], look]
    return [['Click', 'to place'], ['Drag', 'to turn it'], ['Shift wheel', 'turn'], ['Ctrl wheel', 'size'], ['Esc', 'stop'], look]
  }
  if (tool.value === 'measure') return editor.measured.value.length ? [['Click', 'to go on'], ['Backspace', 'one back'], ['Esc', 'clear'], look] : [['Click', 'where to start'], look]
  const sizes: [string, string][] = [['S and move', 'size and strength'], ['Shift wheel', 'size'], look]
  if (tool.value === 'sculpt' && sculpt.mode === 'ramp') return [['Drag', 'from one end of the slope to the other'], ['Shift wheel', 'width'], look]
  if (tool.value === 'sculpt' && sculpt.mode === 'stamp') return editor.stamp.isCopying ? [['Drag', 'a circle around the land to copy'], ['Esc', 'cancel']] : [['Click', 'to stamp'], ['Drag', 'to size and turn it, with Ctrl the height'], ['S and move', 'size and height'], ['R', 'turn'], look]
  if (tool.value === 'sculpt') return [['Drag', 'to shape'], ...(/^(raise|lower|smooth|sharpen)$/.test(sculpt.mode) ? [['Ctrl', 'the other way'] as [string, string]] : []), ...(sculpt.mode === 'height' ? [['Alt click', 'take a height'] as [string, string]] : []), ['Shift', 'smooth'], ...sizes]
  if (tool.value === 'paint') return [['Drag', 'to paint'], ...(paint.layer === 'look' ? [] : [['Ctrl', 'take away'] as [string, string]]), ...(paint.layer === 'splat' || paint.layer === 'biome' ? [['Shift', 'soften'] as [string, string]] : []), ...(paint.layer === 'look' ? [] : [['Alt click', 'pick up'] as [string, string]]), ...sizes]
  const points: [string, string][] = editor.nodes.value.size
    ? [['Drag', 'the arrows or a point'], ['Ctrl click', 'one more'], ...(editor.nodes.value.size > 1 ? [['W E R', 'move, turn, scale'] as [string, string]] : []), ['Del', 'delete'], ['Esc', 'let go'], look]
    : [['Click', 'a point'], ['Drag', 'a box around several'], ['Double click', 'the line for a new point'], ['Esc', 'done'], look]
  if (tool.value === 'paths') return route.key === null ? [['Click', 'a road to change it'], look] : points
  if (tool.value === 'logic' && logic.tab === 'wires') return logic.from ? [['Click', 'what the wire goes to'], ['Esc', 'cancel']] : [['Click', 'a thing with sockets'], look]
  if (isOnZones(editor) && !editor.nodes.value.size) return logic.key === null ? [['Click', 'a zone to change it'], look] : [['Drag', 'a handle'], ['F', 'look at it'], ['Ctrl D', 'duplicate'], ['Del', 'delete'], ['Esc', 'done'], look]
  if (tool.value === 'logic' && logic.key !== null) return points
  if (tool.value === 'logic') return [look, ['Middle button', 'move the view'], ['Wheel', 'zoom']]
  if (editor.selected.value.length) return [['W E R', 'move, turn, scale'], ...(gizmo.value === 'move' ? [['Ctrl drag', 'onto a surface'] as [string, string]] : []), ['Alt drag', 'go around it'], ['Shift drag', 'a copy'], ['Right click', 'more'], look]
  return [['Click', 'to select'], ['Drag', 'a box around several'], look, ['Middle button', 'move the view'], ['Wheel', 'zoom']]
})
</script>

<template>
  <div ref="root" class="map-editor" @dragover.prevent @drop.prevent="onDrop">
    <h1 class="sr-only">Map Editor</h1>
    <header v-if="document" class="top" @click="onPick">
      <MenuBar :menus="allMenus" @open="guide.tips.menuOpened()" />
      <button type="button" class="save" data-guide="save" :class="{ waiting: document.isChanged.value }" :disabled="isSaving" title="Save the map file (Ctrl S)" @click="save($event.shiftKey)"><Save :size="13" /> {{ isSaving ? `Saving ${Math.round(savedPart * 100)}%` : 'Save' }}</button>
      <span class="line" />
      <button type="button" class="icon" data-guide="undo" :disabled="!document.undoName.value" :title="document.undoName.value ? `Undo: ${document.undoName.value} (Ctrl Z)` : 'Nothing to undo'" aria-label="Undo" @click="document.undo()"><Undo2 :size="15" /></button>
      <button type="button" class="icon" :disabled="!document.redoName.value" :title="document.redoName.value ? `Redo: ${document.redoName.value} (Ctrl Y)` : 'Nothing to redo'" aria-label="Redo" @click="document.redo()"><Redo2 :size="15" /></button>
      <nav class="tools" aria-label="Tools">
        <button v-for="x in TOOLS" :key="x.id" type="button" :aria-pressed="tool === x.id" :title="`${x.about} (${x.key})`" :data-tip="x.name" :data-picture="x.id" :data-guide="`tool-${x.id}`" @click="tool = x.id"><component :is="x.icon" :size="14" /> {{ x.name }}</button>
      </nav>
      <div class="handles" role="group" aria-label="What the handles do">
        <button v-for="x in GIZMOS" :key="x.id" type="button" :title="`${x.name} what is selected (${x.key})`" :data-guide="`handle-${x.id}`" :aria-label="x.name" :aria-pressed="(tool === 'select' || editor.nodes.value.size > 0) && gizmo === x.id" @click="setHandle(x.id)"><component :is="x.icon" :size="14" /> <span>{{ x.name }}</span></button>
        <button type="button" title="Move and turn in even steps (N)" aria-label="Snap" :aria-pressed="snap.isOn" @click="snap.isOn = !snap.isOn"><Magnet :size="14" /> <span>Snap</span> <small v-if="snap.isOn">{{ snap.move }} m, {{ snap.turn }}°</small></button>
        <button type="button" class="walk" data-guide="walk" aria-label="Walk" title="Walk around the map on foot (G)" :aria-pressed="isWalking" @click="walk(!isWalking)"><Footprints :size="14" /> <span>Walk</span></button>
        <button type="button" title="Fill the screen (F11). Ctrl W can’t close the page then" aria-label="Fullscreen" :aria-pressed="isFull" @click="toggleFull"><Maximize :size="14" /> <span>Fullscreen</span></button>
        <button type="button" title="Only the map, without the windows (Tab)" aria-label="Only the map" :aria-pressed="workspace.isHidden.value" @click="workspace.isHidden.value = !workspace.isHidden.value"><PanelsTopLeft :size="14" /> <span>Only map</span></button>
        <button type="button" class="find" title="Search tools, settings, prefabs and places (Ctrl K)" aria-label="Search" @click="isSearching = true"><Search :size="14" /> <span>Search</span></button>
        <button type="button" title="Graphics and sound (,)" aria-label="Settings" :aria-pressed="workspace.get('graphics').isOpen" @click="workspace.toggle('graphics')"><SlidersHorizontal :size="14" /> <span>Settings</span></button>
      </div>
    </header>

    <div ref="layer" class="workspace">
      <div ref="canvas" class="canvas" :style="{ left: `${center.x}px`, width: `${center.width}px`, height: `${center.height}px` }" />
      <p v-if="graphics !== 'fine'" class="lost" role="alert">{{ graphics === 'missing' ? 'This browser can’t draw in 3D. Turn on hardware acceleration in its settings, or try another one.' : 'The graphics card stopped drawing. Your map is still here: save it, then reload the page.' }}</p>
      <template v-if="document">
        <Compass v-if="!isWalking" ref="compass" :style="{ left: `${center.x + center.width - 90}px` }" @look="(side) => view?.lookTo(side)" />
        <button v-if="!editor.prefabs.isKnown.value" type="button" class="rust" :style="{ left: `${center.x + 10}px` }" :disabled="!!step" @click="showsFiles = !showsFiles"><FolderOpen :size="14" /> {{ step || library ? 'Opening Rust’s folder' : 'Show Rust’s models' }}</button>
        <p v-if="center.width > 300" class="hints" :style="{ left: `${center.x}px`, width: `${center.width}px`, top: `${center.height - 34}px` }"><span><span v-for="[key, what] in hints" :key="key"><kbd>{{ key }}</kbd>{{ what }}</span></span></p>
        <WalkSight v-if="isWalking" :prompt="prompt" :style="{ left: `${center.x + center.width / 2}px`, top: `${center.height / 2}px` }" />
        <MapNote ref="mapNote" :style="{ left: `${center.x + center.width / 2}px` }" />
        <HeadingStrip v-if="isWalking" ref="strip" :style="{ left: `${center.x + center.width / 2}px` }" />
        <QuickPrefab :thumbnails="thumbnails" :style="{ left: `${center.x + center.width / 2}px` }" />
        <DockWindow id="objects" title="Hierarchy" :workspace="workspace"><ObjectsPanel /></DockWindow>
        <DockWindow id="prefabs" title="Prefabs" :workspace="workspace"><PrefabsPanel :thumbnails="thumbnails" :files="files" @open="showsFiles = true" /></DockWindow>
        <DockWindow id="map" title="Map settings" :workspace="workspace"><MapPanel @check="(workspace.open('check'), check.start())" /></DockWindow>
        <DockWindow id="tool" :title="current.name" :workspace="workspace"><template #actions><button type="button" class="tiny" aria-label="Show me how" title="Show me how, step by step" @pointerdown.stop @dblclick.stop @click="guide.start(lessonFor(tool)!.id)"><GraduationCap :size="13" /></button></template><KeepAlive><component :is="current.panel" @fit="fit" /></KeepAlive></DockWindow>
        <DockWindow id="properties" title="Properties" :workspace="workspace"><PropertiesPanel :thumbnails="thumbnails" /></DockWindow>
        <DockWindow id="graphics" title="Settings" :workspace="workspace"><GraphicsPanel /></DockWindow>
        <DockWindow id="clothes" title="Clothes" :workspace="workspace"><ClothingPanel :client="editor.client.value" :state="player" /></DockWindow>
        <DockWindow id="keys" title="Keys" :workspace="workspace"><KeysPanel /></DockWindow>
        <DockWindow id="check" title="Map check" :workspace="workspace"><CheckPanel :check="check" /></DockWindow>
        <GuideLayer v-if="!isStarting" :guide="guide" :center="center" />
        <span v-for="x in splits" :key="x.key" class="split" :class="{ flat: x.isFlat }" :style="{ left: `${x.box.x}px`, top: `${x.box.y}px`, width: `${x.box.width}px`, height: `${x.box.height}px` }" @pointerdown="split($event, x)" />
        <span v-if="target" class="target" :style="{ left: `${target.x}px`, top: `${target.y}px`, width: `${target.width}px`, height: `${target.height}px` }" />
      </template>
      <div v-if="showsFiles && !isStarting" class="pop" :style="{ left: `${center.x + 10}px` }">
        <button type="button" class="icon" aria-label="Close" @click="showsFiles = false"><X :size="14" /></button>
        <h2>Rust’s own models</h2>
        <p>Pick the folder Rust is installed in. With Steam that’s steamapps › common › Rust. The files are read on this computer and never uploaded.</p>
        <FolderPicker :files="files" />
        <p v-if="files.error.value" class="problem" role="alert">{{ files.error.value }}</p>
      </div>
      <p v-if="problem && !isStarting" class="toast" role="alert">{{ problem }} <button type="button" class="icon" aria-label="Close" @click="problem = ''"><X :size="14" /></button></p>
    </div>

    <ContextMenu v-if="document" @break="breakApart" />

    <footer v-if="document" class="status">
      <span class="name"><b>{{ document.name.value }}</b></span>
      <span v-if="savedNote" class="saved" role="status"><CircleCheck :size="12" /> {{ savedNote }}</span>
      <span v-else-if="document.isChanged.value" class="unsaved">Has changes that aren’t saved</span>
      <button v-if="check.bad.value" type="button" class="bad" title="Show what the map check found" @click="workspace.open('check')"><TriangleAlert :size="12" /> {{ check.bad.value === 1 ? 'Something' : `${check.bad.value} things` }} would go wrong on a server</button>
      <span v-if="keepProblem" class="unkept" role="status" title="A copy on this computer brings your map back after a crash or a closed window. Save the file so nothing is lost.">{{ keepProblem === 'room' ? 'There is no room for a safety copy' : 'No safety copy is kept' }}</span>
      <span class="gap" />
      <span v-if="loading.text" class="loading"><i :style="{ transform: `scaleX(${loading.part || 0.05})` }" />{{ loading.text }}</span>
      <template v-if="spot"><span>{{ gridSquare(spot.position, document.size) }}</span><span class="wide">{{ spot.position[0].toFixed(1) }}, {{ spot.position[2].toFixed(1) }}</span><span>{{ spot.position[1].toFixed(1) }} m high</span><span>{{ Math.round(spot.slope) }}° slope</span></template>
      <span>{{ document.size.toLocaleString('en-US') }} m</span>
    </footer>

    <p v-if="isStarting && isReopening" class="reopening" role="status">{{ busy ? 'Opening your map' : '' }}</p>
    <Transition name="start">
      <StartScreen v-if="isStarting && !isReopening" ref="start" :files="files" :busy="busy" :making="making" :can-build="!!editor.client.value" :problem="problem" :is-refused="isRefused" :is-plain="isPlain" :current="document && { name: document.name.value, size: document.size, objects: document.objects.size }" @create="create" @stop="stop?.abort()" @open="open" @draft="resume()" @back="isStarting = false" />
    </Transition>
    <CommandPalette v-if="isSearching && document" :commands="searchable" :thumbnails="thumbnails" @close="isSearching = false" />
    <ToolTips v-if="root" :area="root" />
    <VersionsWindow v-if="showsVersions" :map="document?.id" :keep="keeping.keep" @open="openVersion" @close="showsVersions = false" />
  </div>
</template>

<style src="./map-editor.css"></style>
