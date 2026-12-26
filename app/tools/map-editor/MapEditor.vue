<script setup lang="ts">
import { FolderOpen, GraduationCap, ListChecks, PanelsTopLeft, Video, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { Thumbnails } from '../asset-explorer/thumbnails'
import { giveKeysBack, takeKeys } from '../control-panel/map3d/browser-keys'
import ClothingPanel from '../control-panel/map3d/ClothingPanel.vue'
import Compass from '../control-panel/map3d/Compass.vue'
import HeadingStrip from '../control-panel/map3d/HeadingStrip.vue'
import MapNote from '../control-panel/map3d/MapNote.vue'
import WalkSight from '../control-panel/map3d/WalkSight.vue'
import type { PlayerState } from '../control-panel/map3d/render/player'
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
import type { Vec3, WorldFile } from './format/world-file'
import { makeMonuments } from './generate/custom-monument'
import { applyPlan } from './generate/plan'
import { stampsAhead } from './generate/stamps'
import type { WorldParts } from './generate/world'
import { Guide } from './guide/guide'
import GuideLayer from './guide/GuideLayer.vue'
import { lessonFor } from './guide/lessons'
import { desktopApp, type TestBranch } from './model/desktop'
import { MapDocument, type MapPathItem, type SharedLists } from './model/document'
import { dropOldDraft, lastKept, openOldDraft } from './model/draft'
import { onZoneKey } from './model/zone-actions'
import { HAS_NEXT_CARBON } from './model/awaited'
import { customPrefabs, readCustomPrefabs } from './model/custom-prefabs'
import { gridsOf } from './model/grids'
import { KINDS } from './model/kinds'
import { plan, readPlans } from './model/plans'
import { makeWithRust } from './model/rust-maker'
import { useKeptViews } from './model/kept-views'
import { itemNames } from './model/prefabs'
import { keepLastLand, keepLastPicture, type MapHandle, rememberMap } from './model/recent'
import type { MapReport } from '../server/calls'
import { nextMapName } from './model/next-name'
import { keepTools, loadSession, restoreSession } from './model/session'
import type { EditorView } from './render/view'
import { findReported, MapReports, poseOf } from './reports/reports'
import ReportsPanel from './reports/ReportsPanel.vue'
import { colorOf } from './share/colors'
import { tokenIn } from './share/invite'
import { SharedMap } from './share/shared-map'
import { type LandPicture, pictureOf } from './terrain/land-picture'
import type { LandOptions } from './terrain/landscape'
import { addActions } from './ui/actions'
import CommandPalette from './ui/CommandPalette.vue'
import type { Command } from './ui/commands'
import CameraPanel from './ui/CameraPanel.vue'
import GraphicsPanel from './ui/GraphicsPanel.vue'
import ContextMenu from './ui/ContextMenu.vue'
import ContextPanel from './ui/ContextPanel.vue'
import DockWindow from './ui/DockWindow.vue'
import { useHints } from './ui/hints'
import { withCommands } from './ui/keys'
import KeysPanel from './ui/KeysPanel.vue'
import { fromAbove } from './ui/map-from-above'
import MapPanel from './ui/MapPanel.vue'
import MainMenu from './ui/MainMenu.vue'
import { useMenus } from './ui/menus'
import ObjectsPanel from './ui/ObjectsPanel.vue'
import PrefabsPanel from './ui/PrefabsPanel.vue'
import QuickPrefab from './ui/QuickPrefab.vue'
import CompareWindow from './ui/CompareWindow.vue'
import RulesWindow from './ui/RulesWindow.vue'
import { showsSelected } from './ui/selected-row'
import SharePanel from './ui/SharePanel.vue'
import StartScreen from './ui/StartScreen.vue'
import TestPanel from './ui/TestPanel.vue'
import StatusLine from './ui/StatusLine.vue'
import { settingGroups } from './ui/settings-list'
import { PANELS, TOOLS } from './ui/tools'
import ToolStrip from './ui/ToolStrip.vue'
import ToolTips from './ui/ToolTips.vue'
import TopBar from './ui/TopBar.vue'
import ViewPanel from './ui/ViewPanel.vue'
import { VIEWS } from './ui/views'
import { useKeeping } from './ui/use-keeping'
import { useMapTest } from './ui/use-map-test'
import { useWindow } from './ui/use-window'
import WorldMap from './ui/WorldMap.vue'
import VersionsWindow from './ui/VersionsWindow.vue'
import { Workspace } from './ui/workspace'

const editor = new Editor()
provide(editorKey, editor)
keepTools(editor)
const { document, tool, place, snap } = editor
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
const loading = ref({ text: '', done: 0, total: 0 })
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

const current = computed(() => TOOLS.find((x) => x.id === tool.value)!)

// ---------- Panels ----------

const workspace = new Workspace()
const { free: room, splits, target, picture, isFitted } = workspace
const layer = useTemplateRef('layer')
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ contentRect }]) => Object.assign(workspace.area, { width: contentRect.width, height: contentRect.height }))

function split(event: PointerEvent, { side, above, below }: (typeof splits.value)[number]) {
  const line = event.currentTarget as HTMLElement
  const area = layer.value!.getBoundingClientRect()
  line.setPointerCapture(event.pointerId)
  line.onpointermove = (e) => (above && below ? workspace.split(above, below, e.clientX - area.left, e.clientY - area.top) : workspace.resizeSide(side, e.clientX - area.left, e.clientY - area.top))
  line.onpointerup = line.onpointercancel = () => (line.onpointermove = null)
}

/** On foot there is only the map, and what was open comes back after. */
let hadView = false
watch(isWalking, (isOn) => {
  workspace.isOnFoot.value = isOn
  if (isOn) hadView = isViewOpen.value
  isCameraOpen.value = false
  isViewOpen.value = !isOn && (hadView || isViewOpen.value)
})

/** Lessons and tips, the search, and what looks for mistakes in the map. */
const guide = new Guide(editor, workspace, () => view, () => (showsFiles.value = true))
guide.tips.onSettings = () => workspace.open('graphics')
const check = new MapCheck(editor)
// It is opened to see what it finds.
watch(() => workspace.isSeen('check'), (isSeen) => isSeen && document.value && !check.findings.value && !check.progress.value && void check.start())
const isSearching = ref(false)
const isMenuOpen = ref(false)
const isViewOpen = ref(false)
/** In the same place, so one at a time. */
const isCameraOpen = ref(false)
watch(isViewOpen, (isOpen) => isOpen && (isCameraOpen.value = false))
watch(isCameraOpen, (isOpen) => isOpen && (isViewOpen.value = false))
watch(() => workspace.isHidden.value, (isHidden) => isHidden && (isMenuOpen.value = isViewOpen.value = isCameraOpen.value = false))
addActions(editor, guide)
editor.commands.add(
  { id: 'camera', name: 'Camera settings', kind: 'View', icon: Video, words: 'speed fly flying walk walking ease acceleration sensitivity mouse invert fov field of view zoom', about: 'How it flies and walks.', run: () => ((workspace.isHidden.value = false), (isCameraOpen.value = true)) },
  ...TOOLS.map((x): Command => ({ id: `tool-${x.id}`, name: x.name, kind: 'Tool', key: x.key, about: `${x.about}.`, icon: x.icon, run: () => pickTool(x.id) })),
  { id: 'check', name: 'Check the map', kind: 'Panels', icon: ListChecks, words: 'errors problems validate test', about: 'Finds what would go wrong on a server.', run: () => (workspace.open('check'), check.start()) },
  ...('desktop' in window ? [] : [{ id: 'site', name: 'Search all of the Carbon site', kind: 'Help', words: 'docs documentation', run: () => openPalette() }])
)

/** Prefabs opened by itself for the Place tool, and goes with it. */
let isAlong = false
watch(() => workspace.isSeen('prefabs'), (isSeen) => !isSeen && (isAlong = false))

function openAlong() {
  if (workspace.isNarrow.value || workspace.isHidden.value || workspace.isSeen('prefabs')) return
  workspace.open('prefabs')
  isAlong = true
}

/** For tools people pick. Others change on their own too, such as after a prefab was dragged onto the map, and leave the panels alone. */
function pickTool(id: ToolId) {
  if (id === 'place') openAlong()
  else if (isAlong) workspace.close('prefabs')
  walk(false)
  tool.value = id
}

// There is nothing to place without the list to pick from.
watch(tool, (value) => value === 'place' && !place.path && !place.custom && !place.isScatter && openAlong())
// Phones show one panel at a time, and that one says what the tool can do.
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
    onLoad: (text, done, total) => (loading.value = { text, done, total }),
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
    onPace: (speed) => {
      editor.graphics.flySpeed = speed
      mapNote.value?.show(`Flying speed ${speed} m/s`)
    },
  })
  aim()
  view.scene.player.be(shared.steamId.value || undefined)
  return true
}

// What is looked at goes to the middle of what the panels leave free.
const aim = () => view?.scene.aimAt({ ...room.value, x: room.value.x - picture.value.x, y: room.value.y - picture.value.y }, picture.value)
watch([room, picture], aim)

// ---------- The game's files ----------

watch(library, async (value) => {
  thumbnails.value?.dispose()
  thumbnails.value = null
  itemNames.value = {}
  editor.prefabs.clear()
  editor.client.value = null
  view?.unloadAssets()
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
    void from.placedNames().then((names) => from === client.value && (itemNames.value = names)).catch(() => {})
    // A new world needs the game's rules, and they take seconds to read. Whoever is still on the start screen may want one next.
    setTimeout(() => {
      if (from === client.value && isStarting.value && !document.value && !busy.value) from.worldRules().catch(() => {})
    }, 1500)
  } catch (ex) {
    problem.value = `Rust’s prefabs couldn’t be listed. ${(ex as Error).message}`
  }
}, { immediate: true })

// The first picture of a prefab takes a moment. That one is made while the map loads, and not when the drawer opens.
watch([thumbnails, document], ([pictures, map]) => {
  const path = map && editor.placeable.value.find(KINDS.find((x) => x.name === 'Deployables')!.has)
  if (pictures && path) pictures.ask('prefab', path)
})

watch(editor.graphics, saveSettings)

// ---------- Opening and saving ----------

const TYPES = [{ description: 'Rust map', accept: { 'application/octet-stream': ['.map'] } }]
/** Cells along each side of the picture that is kept of a map. */
const SEEN = 128
const lookAt = (map: MapDocument) => {
  void keepLastPicture(pictureOf(map.grids, map.size, SEEN), map.size)
  if (seen?.map !== map || seen.revision !== map.revision.value && (isStarting.value || performance.now() - seen.at > SEEN_AGAIN)) {
    seen = { map, revision: map.revision.value, at: performance.now() }
    void keepLastLand(pictureOf(map.grids, map.size, ISLAND), map.size)
  }
}
/** The start screen makes its island of this one. It takes a moment to work out, so not each time the map is kept (ms). */
const ISLAND = 384
const SEEN_AGAIN = 30_000
let seen: { map: MapDocument; revision: number; at: number } | null = null
const keeping = useKeeping(editor, () => view?.pose ?? null, lookAt)
const { problem: keepProblem, note } = keeping
const isSaving = ref(false)
/** How much of the file is written, from 0 to 1. */
const savedPart = ref(0)
/** The earlier versions of the open map, and the other maps in this browser. */
const showsVersions = ref(false)
/** The rules are open, for one of the two generators. */
const rulesFor = ref<'editor' | 'rust' | null>(null)
const isComparing = ref(false)
const savedNote = ref('')

const shared = new SharedMap()
const mayEndSharing = () => !shared.hasGuests.value || confirm('Others are editing this map with you. Opening another one ends that. Go on?')
const mayLeave = () => mayEndSharing() && (!document.value?.isChanged.value || confirm('The open map has changes that aren’t in its file yet. Go on without them?'))

const start = useTemplateRef('start')
/** The start screen is still fading out. The bar of the site goes with it. */
const isLeaving = ref(false)

/** Opens a map in the editor. With a version it goes on where that was left, and with lists it is the one of someone else. */
async function show(file: WorldFile | OpenedMap, name: string, place: { handle: FileHandle | null; fileTime?: number } = { handle: null }, version?: Version, lists?: SharedLists) {
  // The land and the picture of it are worked out at the same time.
  const { keeper } = 'keeper' in file ? file : await withKeeper(file)
  const ready = keeper.pictures(view?.splats ?? null)
  ready.catch(() => {})
  await start.value?.handOver()
  await keeping.leave()
  if (!(await draw())) return keeper.dispose(), null
  // Whoever joins is only connected to the map that comes in now.
  if (!lists) shared.leave()
  const next = new MapDocument(file, name, lists)
  if ('placed' in file && file.placed) {
    next.gather(file.placed.flatMap(({ id, at }) => {
      const custom = plan.value.customs.find((x) => x.id === id)
      const prefab = customPrefabs.value.find((x) => x.id === custom?.prefab)
      return prefab ? [{ at, prefab }] : []
    }))
  }
  if (version) {
    next.id = version.map
    // Going back gives other lists than the ones the numbers of the session count in.
    next.revision.value = version.isLast ? version.revision : Date.now()
    next.isTouched = version.isTouched
    if (version.isChanged || !version.isLast) next.markUnsaved()
  } else next.unsaved.lists = true
  if (lists) next.markUnsaved()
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

/** Which Rust makes the new map, and whether it also makes the land. */
export interface RustChoice {
  branch: TestBranch
  makesLand: boolean
}

/** The rules of the game with what somebody wants different. Their own monuments need the game's files. */
async function plannedWorld() {
  await Promise.all([readPlans(), readCustomPrefabs()])
  // The editor itself gets them a moment after they are open.
  const from = editor.client.value ?? (library.value ? client.value : null)
  if (!from) {
    if (plan.value.customs.length) throw new Error('Your own monuments need Rust’s files. Open its folder first, or take them out of the rules.')
    return { rules: null, customs: [] }
  }
  if (busy.value) busy.value = { text: 'Reading the game’s rules for its worlds', part: 0 }
  const rules = await from.worldRules()
  stop!.signal.throwIfAborted()
  return { rules, customs: makeMonuments(plan.value, customPrefabs.value, rules.rules) }
}

/** Rust's own generator, on its server on this computer. */
async function createWithRust(options: LandOptions, parts: WorldParts | null, { branch, makesLand }: RustChoice, signal: AbortSignal) {
  const { customs } = await plannedWorld()
  let land: Int16Array | undefined
  if (!makesLand) {
    const bare = await createFile(options, onMaking, undefined, signal)
    land = gridsOf(bare.maps, bare.size).grids.height.data as Int16Array
    bare.keeper.dispose()
  }
  let objects = 0
  const { map, report } = await makeWithRust({ branch, size: options.size, seed: options.seed, plan: JSON.parse(JSON.stringify(plan.value)), customs, parts: parts ?? undefined, land }, ({ text, part }) => (busy.value = { text: objects ? `${text}, ${objects.toLocaleString('en-US')} objects so far` : text, part: part ?? 0 }), signal, (world) => {
    objects = world.objects
    making.value = { part: 0, picture: world.picture, pins: world.pins, lines: world.lines }
  })
  busy.value = { text: 'Reading the map', part: 0 }
  const file = await readFile(map, ({ part }) => (busy.value = { text: 'Reading the map', part }))
  await showNew({ ...file, placed: report.placed })
  if (report.unknown.length) problem.value = `This version of Rust doesn’t have ${report.unknown.length === 1 ? 'one of the things' : 'some of the things'} you changed: ${report.unknown.slice(0, 5).join(', ')}.`
}

const create = (options: LandOptions, parts: WorldParts | null, rust: RustChoice | null) => mayLeave() && attempt('Making the land', async () => {
  stop = new AbortController()
  // Something to stop, from the first moment on.
  making.value = { part: 0 }
  try {
    if (rust) return await createWithRust(options, parts, rust, stop.signal)
    const from = editor.client.value
    let world: WorldSource | undefined
    if (parts && from) {
      const planned = await plannedWorld()
      const { customs } = planned
      const rules = applyPlan(planned.rules!, plan.value, customs)
      const own = new Map(customs.map((x) => [x.placed.path, x.stamp]))
      world = { parts, rules, customs, stampOf: stampsAhead(parts, rules, options.size, async (path) => (own.has(path) ? own.get(path)! : from.stamp(path)), stop.signal) }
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

/** One of the maps that were compared. */
function openCompared(map: Blob, name: string) {
  if (!mayLeave()) return
  isComparing.value = false
  void attempt('Reading the map', async () => void (await show(await readFile(map, onMaking), name)))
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
  const { camera } = session
  if (!view || !camera) return
  // The start screen ended looking at all of the map. From there it goes on to where somebody was, once that has faded.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) view.pose = camera
  else setTimeout(() => document.value === map && view?.goTo(camera), 420)
}

/** The map that was open last. Only when asked for: the start screen tells which one it is. */
const resume = () => mayLeave() && attempt('Reading the map', async () => {
  const version = await lastKept()
  if (version) return reopenKept(version)
  const old = await openOldDraft()
  if (old) {
    const map = await show(old.file, old.name, { handle: (old.handle as FileHandle | undefined) ?? null })
    if (map && old.isChanged !== false) map.markUnsaved()
    await keeping.keep()
    if (!keepProblem.value) void dropOldDraft()
  } else throw new Error('The map kept in this browser can’t be read anymore.')
})

/** The start page of the app leads to the last map with `#last`. It's taken out of the address, so the next time counts again. */
async function takeLast() {
  if (location.hash !== '#last') return
  history.replaceState(history.state, '', location.pathname + location.search)
  while (busy.value) await new Promise((resolve) => setTimeout(resolve, 100))
  if (document.value) isStarting.value = false
  else void resume()
}

// ---------- Together with others ----------

const share = () => document.value && void shared.start(document.value)

shared.whereAmI = () => view?.scene.place ?? null
shared.onPlace = (id, place) => view?.scene.others.move(id, place)

/** Everyone else on the map, with the player the game gives them. */
function showPeople() {
  view?.scene.others.set(shared.people.value.filter((x) => x.id !== shared.me.value).map((x) => ({ ...x, color: colorOf(x.id) })))
}
watch([shared.people, shared.me], showPeople)
watch(shared.steamId, (id) => view?.scene.player.be(id || undefined))

function findPerson(id: number) {
  const place = view?.scene.others.placeOf(id)
  if (!place) return
  walk(false)
  editor.focus([place.x, place.y, place.z], 14)
}

/** What is written while the chat can be seen doesn't count as new. */
watch([shared.unread, () => workspace.isSeen('share')], ([count, isSeen]) => count && isSeen && (shared.unread.value = 0))

/** Says why sharing ended, as its panel may be closed. */
watch(shared.problem, (text) => text && workspace.open('share'))

/** How far it is shows on the start screen. */
function join(token: string) {
  if (busy.value || !mayLeave()) return
  isStarting.value = true
  void attempt('Looking for the host', async () => {
    try {
      await shared.join(token, async ({ name, file, lists }) => {
        const map = await show(await readFile(file, onMaking), name, undefined, undefined, lists)
        if (map) workspace.open('share')
        return map
      }, (text, part) => (busy.value = { text, part }))
    } finally {
      making.value = null
    }
  })
}

/** An invite link this page was opened with. It's taken out of the address, so a reload goes on with the copy. */
function takeInvite() {
  const token = location.hash.startsWith('#join=') ? tokenIn(location.hash) : null
  if (!token) return
  history.replaceState(history.state, '', location.pathname + location.search)
  join(token)
}

// ---------- Testing in the game ----------

const tester = useMapTest(document, () => keeping.keeper, () => view?.focus ?? null)
const testStatus = computed(() => tester?.status.value ?? null)
const testing = computed(() => {
  if (!tester) return null
  const step = tester.test.value?.step ?? 'off'
  return tester.sending.value !== null || (step !== 'off' && step !== 'on') ? 'busy' : step
})
if (tester) editor.commands.add({ id: 'test-in-game', name: 'Put the map in the game', kind: 'File', key: 'F5', about: 'Test this map in Rust, or update it there', run: () => (workspace.open('test'), void tester.send()) })

// ---------- Reports from a server ----------

const reports = new MapReports()
reports.onNew = (x) => workspace.isSeen('reports') || mapNote.value?.show(`${x.name} reported something`, 2600)
// Only with a map open, as there is nowhere to go before.
watch(document, (map) => map && HAS_NEXT_CARBON && reports.resume())

/** Where they stood, looking the same way, with what they looked at selected. */
function goToReport(report: MapReport) {
  if (!document.value) return
  walk(false)
  const object = findReported(report, document.value)
  tool.value = 'select'
  editor.select(object ? [object.key] : [])
  view?.goTo(poseOf(report))
  if (!object && report.object) mapNote.value?.show('What they looked at isn’t on this map anymore', 2600)
}

/** Else the others only notice after half a minute. */
const onHide = () => shared.leave()

/** The app asks about unsaved changes only. */
const onLeave = (event: BeforeUnloadEvent) => shared.hasGuests.value && !desktopApp() && event.preventDefault()

useWindow(editor, () => (isSaving.value ? savedPart.value : busy.value ? making.value?.part ?? busy.value.part : null),  openForApp)

/** A map opened outside of the page may come while another one is still being opened. */
async function openForApp(file: FileHandle) {
  while (busy.value) await new Promise((resolve) => setTimeout(resolve, 100))
  void open(null, false, file)
}

/** Nothing is lost by this: the map as it is now becomes an earlier version itself. */
function openVersion(version: Version) {
  if (!mayEndSharing()) return
  showsVersions.value = false
  return attempt('Reading the map', async () => {
    await reopenKept(version)
    // So it is this one that the start screen offers after a reload.
    if (version.isLast && document.value) document.value.unsaved.lists = true
  })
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
    // The file that was picked is the open map from here on, so it goes by that name too.
    if (isOther && handle) map.name.value = handle.name.replace(/\.map$/i, '')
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

/** The whole map from above, over everything else. */
const isMapOpen = ref(false)
const worldMap = useTemplateRef('worldMap')
const whereabouts = () => view?.whereabouts ?? null
const seenFromAbove = fromAbove(editor, (x, z) => view?.isSea(x, z) ?? true)

function toggleMap(isOpen = !isMapOpen.value) {
  if (isOpen) {
    view?.freeMouse()
    isMenuOpen.value = isViewOpen.value = isCameraOpen.value = false
    editor.menu.value = null
  }
  isMapOpen.value = isOpen
}

function goFromMap(at: Vec3) {
  toggleMap(false)
  walk(false)
  editor.focus(at, 220)
}

function breakApart() {
  tool.value = 'select'
  workspace.open('tool')
  void editor.startBreak()
}

/** Unfolds what is selected in the panel of the tool, or brings the whole panel. */
function toggleSelected() {
  const isOwn = tool.value !== 'select' && editor.selected.value.length > 0
  if (isOwn && workspace.isSeen('tool')) showsSelected.value = !showsSelected.value
  else {
    if (isOwn) showsSelected.value = true
    workspace.toggle('tool')
  }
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
  const found = VIEWS.find((x) => code === `Key${x.key.at(-1)}`)
  if (found) editor.view[found.id] = !editor.view[found.id]
  else if (code === 'KeyD') toggleDark()
  else if (code === 'KeyM') workspace.toggle('map')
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
  else pickTool('select')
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

/** With the keyboard from what is along the top through all panels to the map. */
function nextWindow(by: number) {
  const parts = [...root.value!.querySelectorAll<HTMLElement>('.top, .strip, .dock-window, .canvas canvas')]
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
  if (!map || isStarting.value || isSearching.value || showsVersions.value || editor.skins.isBrowsing.value) return
  if (!isWalking.value && !view?.isFlying && (event.key === 'F1' || (event.code === 'KeyK' && (event.ctrlKey || event.metaKey) && !event.shiftKey) || event.key === 'F6')) {
    event.preventDefault()
    event.stopImmediatePropagation()
    isMenuOpen.value = false
    editor.menu.value = null
    return event.key === 'F6' ? nextWindow(event.shiftKey ? -1 : 1) : void (isSearching.value = true)
  }
  // The menu and small lists go through their lines with the keyboard, and close by themselves. The keys the menu shows work in it too.
  if (isMenuOpen.value) {
    if (/^(Arrow.*|Home|End|Enter|Escape|Tab| |Shift|Control|Alt|Meta)$/.test(event.key)) return
    isMenuOpen.value = false
  }
  if (isMapOpen.value) {
    if (event.key === 'Escape' || (event.code === 'KeyM' && !event.ctrlKey && !event.metaKey && !event.altKey)) {
      if (!event.repeat) toggleMap(false)
      event.preventDefault()
      return event.stopImmediatePropagation()
    }
    // From one of its buttons to the next. Who walks goes on walking, and sees it on the map.
    if (/^(Tab|Enter| |Shift)$/.test(event.key) || isWalking.value) return
    worldMap.value?.press(event)
    return event.stopImmediatePropagation()
  }
  if (event.key === 'Escape' && (event.target as Element).closest?.('[role="menu"], .view')) return
  if (isField(event.target)) return
  // On a slider these go to its ends.
  if (/^(Home|End)$/.test(event.key) && (event.target as Element).closest?.('[role="slider"]')) return
  // Else the browser goes to its menu when Alt comes up again.
  if (event.key === 'Alt') return event.preventDefault()
  if (view?.isFlying || (event.repeat && view?.isHeld(event.code))) return
  if (isWalking.value) {
    // Everything else moves who walks. With Ctrl held to crouch, letters would be shortcuts of the browser.
    if (event.ctrlKey || event.metaKey) event.preventDefault()
    if (event.repeat) return
    if (event.code === 'KeyE') view?.useDoor()
    // In a panel it goes from one thing to the next, as everywhere. Shift is held to run.
    else if (event.code === 'Tab' && (!event.shiftKey || window.document.pointerLockElement) && isOnMap(event)) {
      workspace.toggle('clothes')
      if (workspace.get('clothes').isOpen) view?.freeMouse()
    }
    else if (event.code === 'KeyM') toggleMap()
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
  else if (event.code === 'KeyM' && !event.shiftKey) toggleMap()
  else if (event.code === 'KeyU') toggleSelected()
  else if (event.code === 'KeyN') editor.snap.isOn = !editor.snap.isOn
  // The same as in Unity.
  else if (event.code === 'KeyZ') snap.pivot = snap.pivot === 'pivot' ? 'center' : 'pivot'
  else if (event.code === 'KeyX') snap.space = snap.space === 'global' ? 'local' : snap.space === 'local' ? 'grid' : 'global'
  else if (event.code === 'KeyJ') snap.toObjects = !snap.toObjects
  else if (event.code === 'KeyR' && tool.value === 'place') place.turn = (place.turn + (event.shiftKey ? 345 : 15)) % 360
  else if (event.code === 'KeyR' && tool.value === 'sculpt' && editor.sculpt.mode === 'stamp') editor.stamp.turn = (editor.stamp.turn + (event.shiftKey ? 345 : 15)) % 360
  else if (HANDLE_KEYS[event.code]) setHandle(HANDLE_KEYS[event.code]!)
  else if (event.key === '?') workspace.toggle('keys')
  else {
    const shown = PANELS.find((x) => x.key && (x.key === ',' ? event.key === ',' : event.code === `Key${x.key}`))
    if (shown) workspace.toggle(shown.id)
    else isDone = false
  }
  if (!isDone) return
  event.preventDefault()
  // The camera and the site's search listen for some of the same keys.
  event.stopImmediatePropagation()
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
  observer?.observe(layer.value!)
  addEventListener('beforeunload', onLeave)
  addEventListener('pagehide', onHide)
  addEventListener('hashchange', takeInvite)
  addEventListener('hashchange', takeLast)
  takeInvite()
  void takeLast()
})
onBeforeUnmount(() => {
  isGone = true
  guide.dispose()
  check.dispose()
  reports.dispose()
  shared.leave()
  shared.stopWatching()
  removeEventListener('beforeunload', onLeave)
  removeEventListener('pagehide', onHide)
  removeEventListener('hashchange', takeInvite)
  removeEventListener('hashchange', takeLast)
  observer?.disconnect()
  removeEventListener('keydown', onKey, true)
  window.document.removeEventListener('fullscreenchange', onFullscreen)
  if (isFull.value) void window.document.exitFullscreen()
  giveKeysBack()
  thumbnails.value?.dispose()
  view?.dispose()
})

// What the app has to know before it restarts for a new version.
defineExpose({
  hasMap: computed(() => !!document.value),
  isFree: computed(() => !busy.value && !isSaving.value && shared.role.value === 'none'),
  isShared: computed(() => shared.role.value !== 'none'),
  /** Keeps the newest changes. Gives whether nothing is lost if the page goes now. */
  keep: async () => {
    if (busy.value || isSaving.value) return false
    document.value?.commit()
    await keeping.keep()
    const map = document.value
    return !map?.isChanged.value || (!map.hasUnsaved && !keeping.problem.value)
  },
})

const { menus, searchable } = useMenus(editor, workspace, guide, {
  isSaving, isWalking, isFull, kept, free, seeAll, breakApart, findPrefab, keepView, goToView, toggleDark, openMap: () => toggleMap(true),
  hasFiles: computed(() => !!library.value),
  start: () => (isStarting.value = true),
  save: (isNew) => void save(isNew),
  openFiles: () => (showsFiles.value = true),
  openVersions: () => (showsVersions.value = true),
  search: () => (isSearching.value = true),
  check: () => (workspace.open('check'), void check.start()),
  walk: () => walk(true),
  toggleFull: () => void toggleFull(),
})
const hints = useHints(editor, isWalking, isNoclip)
const settings = settingGroups(editor, workspace, 'The 3D map in the Control Panel')
const keys = computed(() => withCommands(editor.commands))

function toggleMenu() {
  isMenuOpen.value = !isMenuOpen.value
  if (isMenuOpen.value) guide.tips.menuOpened()
}
</script>

<template>
  <div ref="root" class="map-editor" :class="{ whole: document && !isStarting && !isLeaving }" @dragover.prevent @drop.prevent="onDrop">
    <h1 class="sr-only">Map Editor</h1>
    <div ref="layer" class="workspace" :class="{ fitted: isFitted }">
      <div ref="canvas" class="canvas" :style="isFitted ? { left: `${picture.x}px`, top: `${picture.y}px`, width: `${picture.width}px`, height: `${picture.height}px` } : undefined" />
      <p v-if="graphics !== 'fine'" class="lost" role="alert">{{ graphics === 'missing' ? 'This browser can’t draw in 3D. Turn on hardware acceleration in its settings, or try another one.' : 'The graphics card stopped drawing. Your map is still here: save it, then reload the page.' }}</p>
      <template v-if="document">
        <template v-if="!workspace.isHidden.value">
          <TopBar :workspace="workspace" :is-menu-open="isMenuOpen" :is-view-open="isViewOpen" :is-camera-open="isCameraOpen" @camera="isCameraOpen = !isCameraOpen" :is-walking="isWalking" :is-full="isFull" :is-saving="isSaving" :saved-part="savedPart" :keep-problem="keepProblem" :saved-note="savedNote" :people="shared.role.value === 'none' ? 0 : shared.people.value.length" :unread="shared.unread.value" :testing="testing" @menu="toggleMenu" @view="isViewOpen = !isViewOpen" @save="save" @search="isSearching = true" @map="toggleMap(true)" @walk="walk(!isWalking)" @full="toggleFull" />
          <ToolStrip :workspace="workspace" :bad="check.bad.value" :warnings="check.warnings.value" :reports="reports.open.value.length" @pick="pickTool" />
          <StatusLine :hints="hints" :loading="loading" :is-across="workspace.hasDrawer.value || isFitted" :spot="editor.spot.value" :size="document.size">
            <template v-if="testStatus" #default><button type="button" class="test-status" :class="testStatus.kind" title="The server this map is tested on. Click for more" @click="workspace.open('test')"><i />{{ testStatus.text }}</button></template>
          </StatusLine>
          <MainMenu v-if="isMenuOpen" :menus="menus" @close="isMenuOpen = false" />
          <ViewPanel v-if="isViewOpen" v-model:is-fitted="isFitted" v-model:hour="editor.view.hour" :views="VIEWS" :view="editor.view" :graphics="editor.graphics" dark-key="Shift D" :style="{ top: `${room.y}px`, right: `${workspace.area.width - workspace.edge.value}px`, maxHeight: `${room.height}px` }" :kept="kept" :free="free" @close="isViewOpen = false" @keep="keepView" @go="goToView" @all="seeAll" />
          <CameraPanel v-if="isCameraOpen" :style="{ top: `${room.y}px`, right: `${workspace.area.width - workspace.edge.value}px`, maxHeight: `${room.height}px` }" :graphics="editor.graphics" :is-walking="isWalking" @close="isCameraOpen = false" />
        </template>
        <button v-else type="button" class="bring-back" title="Bring the panels back (Tab)" @click="workspace.isHidden.value = false"><PanelsTopLeft :size="16" /> Show panels</button>
        <Compass v-if="!isWalking" ref="compass" :style="{ left: `${workspace.edge.value - 88 - (isViewOpen || isCameraOpen ? 263 : 0)}px`, top: `${workspace.isHidden.value ? 46 : room.y + 9}px` }" @look="(side) => view?.lookTo(side)" />
        <button v-if="!editor.prefabs.isKnown.value" type="button" class="rust" :style="{ left: `${room.x + 10}px`, top: `${room.y + 10}px` }" :disabled="!!step" @click="showsFiles = !showsFiles"><FolderOpen :size="14" /> {{ step || library ? 'Opening Rust’s folder' : 'Show Rust’s models' }}</button>
        <WalkSight v-if="isWalking" :prompt="prompt" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + room.height / 2}px` }" />
        <MapNote ref="mapNote" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + 14}px` }" />
        <HeadingStrip v-if="isWalking" ref="strip" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + 6}px`, maxWidth: `${room.width - 20}px` }" />
        <QuickPrefab :thumbnails="thumbnails" :style="{ left: `${room.x + room.width / 2}px` }" />
        <DockWindow id="objects" title="Hierarchy" hotkey="H" :workspace="workspace"><ObjectsPanel /></DockWindow>
        <DockWindow id="prefabs" title="Prefabs" hotkey="O" :workspace="workspace"><PrefabsPanel :thumbnails="thumbnails" :files="files" @open="showsFiles = true" /></DockWindow>
        <DockWindow id="map" title="Map settings" hotkey="Shift M" :workspace="workspace"><MapPanel @check="(workspace.open('check'), check.start())" /></DockWindow>
        <DockWindow id="tool" :title="current.name" :hotkey="current.key" :workspace="workspace"><template #actions><button type="button" class="show-me" :title="lessonFor(tool) ? 'Show me how, step by step' : 'First steps'" @pointerdown.stop @dblclick.stop @click="guide.start(lessonFor(tool)?.id ?? 'first')"><GraduationCap :size="15" /> Show me</button></template><ContextPanel :tool="current" :thumbnails="thumbnails" @fit="fit" /></DockWindow>
        <DockWindow id="graphics" title="Settings" hotkey="," :workspace="workspace"><GraphicsPanel :groups="settings" :stats="editor.stats.value" elsewhere="Ctrl K searches everything else." /></DockWindow>
        <DockWindow id="clothes" title="Clothes" hotkey="C" :workspace="workspace"><ClothingPanel :client="editor.client.value" :state="player" /></DockWindow>
        <DockWindow id="keys" title="Keys" hotkey="?" :workspace="workspace"><KeysPanel :groups="keys" elsewhere="Ctrl K finds commands without one too." /></DockWindow>
        <DockWindow id="check" title="Map check" :workspace="workspace"><CheckPanel :check="check" /></DockWindow>
        <DockWindow v-if="HAS_NEXT_CARBON" id="reports" title="Reports" :workspace="workspace"><ReportsPanel :reports="reports" @go="goToReport" /></DockWindow>
        <DockWindow v-if="tester" id="test" title="Test in game" :workspace="workspace"><TestPanel :tester="tester" /></DockWindow>
        <DockWindow id="share" title="Share" :workspace="workspace"><SharePanel :shared="shared" @start="share" @join="join" @find="findPerson" /></DockWindow>
        <WorldMap v-if="isMapOpen && !isStarting && seenFromAbove" ref="worldMap" :map="seenFromAbove" :whereabouts="whereabouts" @close="toggleMap(false)" @go="goFromMap" />
        <GuideLayer v-if="!isStarting" :guide="guide" :room="room" :height="workspace.area.height" />
        <span v-for="x in splits" :key="x.key" class="split" :class="{ flat: x.isFlat }" :style="{ left: `${x.box.x}px`, top: `${x.box.y}px`, width: `${x.box.width}px`, height: `${x.box.height}px` }" @pointerdown="split($event, x)" />
        <span v-if="target" class="target" :style="{ left: `${target.x}px`, top: `${target.y}px`, width: `${target.width}px`, height: `${target.height}px` }" />
      </template>
      <div v-if="showsFiles && !isStarting" class="pop" :style="{ left: `${room.x + 10}px`, top: `${room.y + 10}px` }">
        <button type="button" class="icon" aria-label="Close" @click="showsFiles = false"><X :size="14" /></button>
        <h2>Rust’s own models</h2>
        <p>Pick the folder Rust is installed in. With Steam that’s steamapps › common › Rust. The files are read on this computer and never uploaded.</p>
        <FolderPicker :files="files" />
        <p v-if="files.error.value" class="problem" role="alert">{{ files.error.value }}</p>
      </div>
      <p v-if="problem && !isStarting" class="toast" role="alert" :style="{ left: `${room.x + room.width / 2}px`, bottom: `${workspace.area.height - room.y - room.height + 44}px` }">{{ problem }} <button type="button" class="icon" aria-label="Close" @click="problem = ''"><X :size="14" /></button></p>
    </div>

    <ContextMenu v-if="document" @break="breakApart" />

    <Transition name="start" @before-leave="isLeaving = true" @after-leave="isLeaving = false" @leave-cancelled="isLeaving = false">
      <StartScreen v-if="isStarting" ref="start" :files="files" :busy="busy" :making="making" :can-build="!!editor.client.value" :problem="problem" :is-refused="isRefused" :is-plain="isPlain" :current="document && { name: document.name.value, size: document.size, objects: document.objects.size }" @create="create" @rules="rulesFor = $event" @compare="isComparing = true" @stop="stop?.abort()" @open="open" @draft="resume()" @join="join" @back="isStarting = false" />
    </Transition>
    <CommandPalette v-if="isSearching && document" :commands="searchable" :thumbnails="thumbnails" @close="isSearching = false" />
    <ToolTips v-if="root" :area="root" />
    <RulesWindow v-if="rulesFor" :client="editor.client.value ?? client" :is-rust="rulesFor === 'rust'" @close="rulesFor = null" />
    <CompareWindow v-if="isComparing" :path-of="(id) => editor.prefabs.pathOf(id)" @open="openCompared" @close="isComparing = false" />
    <VersionsWindow v-if="showsVersions" :map="document?.id" :keep="keeping.keep" @open="openVersion" @close="showsVersions = false" />
  </div>
</template>

<style src="./map-editor.css"></style>
<style src="./ui/bars.css"></style>
