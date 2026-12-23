<script setup lang="ts">
import { Boxes, Brush, Cable, FilePlus2, FolderOpen, Keyboard, LayoutGrid, Magnet, Map as MapIcon, MousePointer2, Move3d, Package, PanelsTopLeft, Redo2, Rotate3d, Route, Save, Scale3d, Shovel, SlidersHorizontal, Undo2, X } from '@lucide/vue'
import { type Component, computed, onBeforeUnmount, onMounted, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { Thumbnails } from '../asset-explorer/thumbnails'
import { gridSquare } from '../control-panel/map3d/world/places'
import FolderPicker from '../rust-files/FolderPicker.vue'
import { useRustFiles } from '../rust-files/use-rust-files'
import { Editor, editorKey, type ToolId } from './editor'
import { createFile, readFile, type WorldSource, writeFile } from './format/files'
import type { MakingProgress } from './format/worker'
import type { WorldFile } from './format/world-file'
import type { WorldParts } from './generate/world'
import { MapDocument, type MapPathItem } from './model/document'
import { keepDraft, openDraft } from './model/draft'
import type { EditorView } from './render/view'
import type { LandOptions } from './terrain/landscape'
import DockWindow from './ui/DockWindow.vue'
import LogicPanel from './ui/LogicPanel.vue'
import MapPanel from './ui/MapPanel.vue'
import ObjectsPanel from './ui/ObjectsPanel.vue'
import PaintPanel from './ui/PaintPanel.vue'
import PathsPanel from './ui/PathsPanel.vue'
import PlacePanel from './ui/PlacePanel.vue'
import PrefabsPanel from './ui/PrefabsPanel.vue'
import PropertiesPanel from './ui/PropertiesPanel.vue'
import SculptPanel from './ui/SculptPanel.vue'
import SelectPanel from './ui/SelectPanel.vue'
import StartScreen from './ui/StartScreen.vue'
import { type WindowId, Workspace } from './ui/workspace'

const editor = new Editor()
provide(editorKey, editor)
const { document, tool, spot, place, gizmo, snap } = editor
const files = useRustFiles(30_000)
const { client, library, step } = files

const root = useTemplateRef('root')
const canvas = useTemplateRef('canvas')
const thumbnails = shallowRef<Thumbnails | null>(null)
const isStarting = ref(true)
const busy = ref<{ text: string; part: number } | null>(null)
const problem = ref('')
const loading = ref({ text: '', part: 0 })
const graphics = ref<'fine' | 'missing' | 'lost'>('fine')
const showsFiles = ref(false)
let view: EditorView | null = null
let isGone = false

const TOOLS: { id: ToolId; name: string; key: string; icon: Component; panel: Component }[] = [
  { id: 'select', name: 'Select', key: 'V', icon: MousePointer2, panel: SelectPanel },
  { id: 'place', name: 'Place', key: 'P', icon: Package, panel: PlacePanel },
  { id: 'sculpt', name: 'Shape', key: 'T', icon: Shovel, panel: SculptPanel },
  { id: 'paint', name: 'Paint', key: 'B', icon: Brush, panel: PaintPanel },
  { id: 'paths', name: 'Roads', key: 'L', icon: Route, panel: PathsPanel },
  { id: 'logic', name: 'Logic', key: 'I', icon: Cable, panel: LogicPanel },
]
const current = computed(() => TOOLS.find((x) => x.id === tool.value)!)

// ---------- Windows ----------

const workspace = new Workspace()
const { center, splits, target } = workspace
const layer = useTemplateRef('layer')
const PANELS: { id: WindowId; name: string; icon: Component; key?: string }[] = [
  { id: 'tool', name: 'Tool settings', icon: SlidersHorizontal },
  { id: 'properties', name: 'Properties', icon: PanelsTopLeft },
  { id: 'prefabs', name: 'Prefabs', icon: LayoutGrid, key: 'O' },
  { id: 'objects', name: 'Objects on the map', icon: Boxes },
  { id: 'map', name: 'Map', icon: MapIcon, key: 'M' },
  { id: 'keys', name: 'Keys', icon: Keyboard, key: '?' },
]
const GIZMOS = [
  { id: 'move', name: 'Move (1)', icon: Move3d },
  { id: 'turn', name: 'Turn (2)', icon: Rotate3d },
  { id: 'scale', name: 'Scale (3)', icon: Scale3d },
] as const

const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ contentRect }]) => Object.assign(workspace.area, { width: contentRect.width, height: contentRect.height }))

function split(event: PointerEvent, { side, above, below }: (typeof splits.value)[number]) {
  const line = event.currentTarget as HTMLElement
  const area = layer.value!.getBoundingClientRect()
  line.setPointerCapture(event.pointerId)
  line.onpointermove = (e) => (above && below ? workspace.split(above, below, e.clientY - area.top) : workspace.resizeSide(side, e.clientX - area.left))
  line.onpointerup = line.onpointercancel = () => (line.onpointermove = null)
}

// There is nothing to place without the list to pick from.
watch(tool, (value) => value === 'place' && !place.path && !place.custom && !workspace.isNarrow.value && workspace.open('prefabs'))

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
  } catch (ex) {
    problem.value = `Rust’s prefabs couldn’t be listed. ${(ex as Error).message}`
  }
}, { immediate: true })

// ---------- Opening and saving ----------

type SaveHandle = { name: string; getFile(): Promise<File>; createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }
const TYPES = [{ description: 'Rust map', accept: { 'application/octet-stream': ['.map'] } }]
let handle: SaveHandle | null = null
const isSaving = ref(false)
const savedNote = ref('')

const mayLeave = () => !document.value?.isChanged.value || confirm('The open map has changes that aren’t in its file yet. Go on without them?')

async function show(file: WorldFile, name: string, isNew: boolean) {
  if (!(await draw())) return
  const next = new MapDocument(file, name)
  if (isNew) next.unsaved.lists = true
  for (const x of ['height', 'water', 'splat', 'biome', 'topology', 'alpha'] as const) next.unsaved.grids.add(x)
  editor.setDocument(next)
  isStarting.value = false
  busy.value = null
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
      world = { parts, rules: await from.worldRules(), stampOf: (path) => from.stamp(path) }
      stop.signal.throwIfAborted()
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

async function showNew(file: WorldFile) {
  handle = null
  await show(file, 'New map', true)
}

const open = (picked: File | null) => mayLeave() && attempt('Reading the map', async () => {
  let from = picked
  let next: SaveHandle | null = null
  if (!from) {
    ;[next] = await (window as unknown as { showOpenFilePicker(options: object): Promise<SaveHandle[]> }).showOpenFilePicker({ types: TYPES })
    from = await next.getFile()
  }
  const file = await readFile(from)
  handle = next
  await show(file, from.name.replace(/\.map$/i, ''), false)
})

const resume = () => mayLeave() && attempt('Reading the map', async () => {
  const draft = await openDraft()
  if (!draft) throw new Error('The map kept in this browser can’t be read anymore.')
  handle = null
  await show(draft.file, draft.name, true)
  document.value?.markUnsaved()
})

async function save(isNew = false) {
  const map = document.value
  if (!map || isSaving.value) return
  isSaving.value = true
  problem.value = ''
  savedNote.value = ''
  try {
    const canPick = 'showSaveFilePicker' in window
    const name = `${map.name.value.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'map'}.map`
    // Asked first: the browser only allows it right after a click.
    if (canPick && (isNew || !handle)) handle = await (window as unknown as { showSaveFilePicker(options: object): Promise<SaveHandle> }).showSaveFilePicker({ suggestedName: name, types: TYPES })
    map.commit()
    const file = await writeFile(map.toFile())
    if (canPick && handle) {
      const stream = await handle.createWritable()
      await stream.write(file)
      await stream.close()
    } else {
      const url = URL.createObjectURL(file)
      Object.assign(window.document.createElement('a'), { href: url, download: name }).click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }
    map.markSaved()
    savedNote.value = `Saved, ${(file.size / 1048576).toFixed(1)} MB`
    setTimeout(() => (savedNote.value = ''), 5000)
  } catch (ex) {
    if (!(ex instanceof DOMException && ex.name === 'AbortError')) problem.value = `The map couldn’t be saved. ${(ex as Error).message}`
  }
  isSaving.value = false
}

/** Keeps the map in the browser now and then, so a closed tab loses little. */
let isKeeping = false
async function keep() {
  const map = document.value
  if (!map || isKeeping || map.isOpen || (!map.unsaved.lists && !map.unsaved.grids.size) || !map.isChanged.value) return
  isKeeping = true
  await keepDraft(map).catch(() => {})
  isKeeping = false
}
const timer = setInterval(keep, 20_000)

function onLeave(event: BeforeUnloadEvent) {
  if (document.value?.isChanged.value) event.preventDefault()
}

// ---------- Keys ----------

const isField = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !/^(range|checkbox)$/.test((target as HTMLInputElement).type)))

function onKey(event: KeyboardEvent) {
  const map = document.value
  if (!map || isStarting.value || isField(event.target)) return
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
    else if (event.code === 'KeyG') event.shiftKey ? editor.ungroup() : editor.group()
    else if (event.code === 'KeyA' && tool.value === 'select') editor.select(map.objects.keys())
    else isDone = false
  } else if (event.altKey) isDone = false
  else if (event.key === 'Escape') {
    if (isDrawing) editor.cancelDrawing()
    else if (logic.from) logic.from = null
    else if (tool.value === 'place') (place.path = ''), (place.custom = null)
    else editor.select([])
  } else if (event.key === 'Enter' && isDrawing) editor.finishDrawing()
  else if (event.key === 'Backspace' && isDrawing) view?.undoPoint()
  else if ((event.key === 'Delete' || event.key === 'Backspace') && tool.value === 'select') editor.remove()
  else if (event.key === 'End') editor.drop()
  else if (event.key === '[') brush.radius = Math.max(1, Math.round(brush.radius * 0.85))
  else if (event.key === ']') brush.radius = Math.min(400, Math.ceil(brush.radius * 1.15))
  else if (event.code === 'KeyF') editor.focusSelection()
  else if (event.code === 'KeyN') editor.snap.isOn = !editor.snap.isOn
  else if (event.code === 'KeyR' && tool.value === 'place') place.turn = (place.turn + (event.shiftKey ? 345 : 15)) % 360
  else if (/^Digit[123]$/.test(event.code)) editor.gizmo.value = (['move', 'turn', 'scale'] as const)[Number(event.code[5]) - 1]
  else if (event.key === '?') workspace.toggle('keys')
  else if (event.code === 'KeyM') workspace.toggle('map')
  else if (event.code === 'KeyO') workspace.toggle('prefabs')
  else {
    const picked = TOOLS.find((x) => event.code === `Key${x.key}`)
    if (picked) tool.value = picked.id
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

watch(tool, () => editor.cancelDrawing())

function fit(path: MapPathItem) {
  document.value!.edit('Fit the land', () => view!.fitLand(path))
}

function onDrop(event: DragEvent) {
  const file = event.dataTransfer?.files[0]
  if (file?.name.toLowerCase().endsWith('.map')) void open(file)
}

onMounted(() => {
  addEventListener('keydown', onKey, true)
  addEventListener('beforeunload', onLeave)
  observer?.observe(layer.value!)
})
onBeforeUnmount(() => {
  isGone = true
  clearInterval(timer)
  observer?.disconnect()
  void keep()
  removeEventListener('keydown', onKey, true)
  removeEventListener('beforeunload', onLeave)
  thumbnails.value?.dispose()
  view?.dispose()
})

const KEYS: [string, string][] = [
  ['Right button', 'Turn the view'], ['Middle button', 'Move the view'], ['Wheel', 'Zoom'], ['W A S D, Q E', 'Move, down and up'],
  ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['Ctrl S', 'Save'], ['1 2 3', 'Move, turn, scale'], ['N', 'Snap'], ['F', 'Look at the selection'],
  ['Ctrl C, X, V, D', 'Copy, cut, paste, duplicate'], ['Ctrl G', 'Group'], ['Del', 'Delete'], ['End', 'Drop to the ground'], ['[ ]', 'Brush size'], ['Shift, Ctrl', 'Smooth, reverse the brush'], ['Esc', 'Stop or deselect'], ['V P T B L I', 'Tools'], ['O, M', 'Prefabs, map'],
]
</script>

<template>
  <div ref="root" class="map-editor" @dragover.prevent @drop.prevent="onDrop">
    <h1 class="sr-only">Map Editor</h1>
    <header v-if="document" class="top" @click="onPick">
      <button type="button" class="icon" title="New or open" aria-label="New or open" @click="isStarting = true"><FilePlus2 :size="16" /></button>
      <button type="button" class="icon" :disabled="isSaving" title="Save (Ctrl S). With Shift under another name" aria-label="Save" @click="save($event.shiftKey)"><Save :size="16" /></button>
      <span class="line" />
      <button type="button" class="icon" :disabled="!document.undoName.value" :title="document.undoName.value ? `Undo: ${document.undoName.value} (Ctrl Z)` : 'Nothing to undo'" aria-label="Undo" @click="document.undo()"><Undo2 :size="16" /></button>
      <button type="button" class="icon" :disabled="!document.redoName.value" :title="document.redoName.value ? `Redo: ${document.redoName.value} (Ctrl Y)` : 'Nothing to redo'" aria-label="Redo" @click="document.redo()"><Redo2 :size="16" /></button>
      <span class="line" />
      <button v-for="x in GIZMOS" :key="x.id" type="button" class="icon" :title="x.name" :aria-label="x.name" :aria-pressed="gizmo === x.id" @click="(gizmo = x.id), (tool = 'select')"><component :is="x.icon" :size="16" /></button>
      <button type="button" class="icon" title="Snap (N)" aria-label="Snap" :aria-pressed="snap.isOn" @click="snap.isOn = !snap.isOn"><Magnet :size="16" /></button>
      <span class="name"><b>{{ document.name.value }}</b><i v-if="document.isChanged.value" title="Has changes that aren’t saved" /><small v-if="savedNote || isSaving" role="status">{{ savedNote || 'Saving' }}</small></span>
      <button v-if="!editor.prefabs.isKnown.value" type="button" class="rust" :disabled="!!step" @click="showsFiles = !showsFiles"><FolderOpen :size="14" /> {{ step || library ? 'Opening Rust’s folder' : 'Show Rust’s models' }}</button>
      <button v-for="x in PANELS" :key="x.id" type="button" class="icon" :title="x.key ? `${x.name} (${x.key})` : x.name" :aria-label="x.name" :aria-pressed="workspace.get(x.id).isOpen" @click="workspace.toggle(x.id)"><component :is="x.icon" :size="16" /></button>
    </header>

    <div class="middle">
      <nav v-if="document" class="rail" aria-label="Tools" @click="onPick">
        <button v-for="x in TOOLS" :key="x.id" type="button" class="icon" :aria-pressed="tool === x.id" :title="`${x.name} (${x.key})`" :aria-label="x.name" @click="tool = x.id"><component :is="x.icon" :size="17" /></button>
      </nav>
      <div ref="layer" class="workspace">
        <div ref="canvas" class="canvas" :style="{ left: `${center.x}px`, width: `${center.width}px`, height: `${center.height}px` }" />
        <p v-if="graphics !== 'fine'" class="lost" role="alert">{{ graphics === 'missing' ? 'This browser can’t draw in 3D. Turn on hardware acceleration in its settings, or try another one.' : 'The graphics card stopped drawing. Your map is still here: save it, then reload the page.' }}</p>
        <template v-if="document">
          <DockWindow id="tool" :title="current.name" :workspace="workspace"><KeepAlive><component :is="current.panel" @fit="fit" /></KeepAlive></DockWindow>
          <DockWindow id="properties" title="Properties" :workspace="workspace"><PropertiesPanel /></DockWindow>
          <DockWindow id="prefabs" title="Prefabs" :workspace="workspace"><PrefabsPanel :thumbnails="thumbnails" /></DockWindow>
          <DockWindow id="objects" title="Objects on the map" :workspace="workspace"><ObjectsPanel /></DockWindow>
          <DockWindow id="map" title="Map" :workspace="workspace"><MapPanel /></DockWindow>
          <DockWindow id="keys" title="Keys" :workspace="workspace">
            <div class="panel-body">
              <dl class="keys"><div v-for="[key, what] in KEYS" :key="key"><dt>{{ key }}</dt><dd>{{ what }}</dd></div></dl>
              <button type="button" class="button small" @click="workspace.reset()">Put all windows back</button>
            </div>
          </DockWindow>
          <span v-for="x in splits" :key="x.key" class="split" :class="{ flat: x.above }" :style="{ left: `${x.box.x}px`, top: `${x.box.y}px`, width: `${x.box.width}px`, height: `${x.box.height}px` }" @pointerdown="split($event, x)" />
          <span v-if="target" class="target" :style="{ left: `${target.x}px`, top: `${target.y}px`, width: `${target.width}px`, height: `${target.height}px` }" />
        </template>
        <div v-if="showsFiles && !isStarting" class="pop">
          <button type="button" class="icon" aria-label="Close" @click="showsFiles = false"><X :size="14" /></button>
          <h2>Rust’s own models</h2>
          <p>Pick the folder Rust is installed in. With Steam that’s steamapps › common › Rust. The files are read on this computer and never uploaded.</p>
          <FolderPicker :files="files" />
          <p v-if="files.error.value" class="problem" role="alert">{{ files.error.value }}</p>
        </div>
        <p v-if="problem && !isStarting" class="toast" role="alert">{{ problem }} <button type="button" class="icon" aria-label="Close" @click="problem = ''"><X :size="14" /></button></p>
      </div>
    </div>

    <footer v-if="document" class="status">
      <template v-if="spot"><span>{{ gridSquare(spot.position, document.size) }}</span><span class="wide">{{ spot.position[0].toFixed(1) }}, {{ spot.position[2].toFixed(1) }}</span><span>{{ spot.position[1].toFixed(1) }} m high</span><span>{{ Math.round(spot.slope) }}° slope</span></template>
      <span class="gap" />
      <span v-if="loading.text" class="loading"><i :style="{ transform: `scaleX(${loading.part || 0.05})` }" />{{ loading.text }}</span>
      <span v-if="editor.selected.value.length">{{ editor.selected.value.length.toLocaleString('en-US') }} selected</span>
    </footer>

    <StartScreen v-if="isStarting" :files="files" :busy="busy" :making="making" :can-build="!!editor.client.value" :problem="problem" :can-go-back="!!document" @create="create" @stop="stop?.abort()" @open="open" @draft="resume" @back="isStarting = false" />
  </div>
</template>

<style src="./map-editor.css"></style>
