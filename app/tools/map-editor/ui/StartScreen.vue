<script setup lang="ts">
import { ArrowRight, CircleCheck, Dices, Download, FileUp, FolderOpen, GitCompare, ListChecks, LoaderCircle, Mountain, Pause, Play, SlidersHorizontal, Sparkles, Trash2, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import FolderPicker from '../../rust-files/FolderPicker.vue'
import type { RustFiles } from '../../rust-files/use-rust-files'
import { LandPainter } from '../format/files'
import type { MakingProgress } from '../format/worker'
import { countChanges } from '../generate/plan'
import type { WorldParts } from '../generate/world'
import { canDownload, DOWNLOAD, type TestBranch } from '../model/desktop'
import { type DraftInfo, draftInfo, dropDraft } from '../model/draft'
import { BIOMES } from '../model/layers'
import { plan, readPlans } from '../model/plans'
import { canUseRust } from '../model/rust-maker'
import { forgetMap, type KeptLand, landOf, lastLand, lastPicture, loadLastLand, loadLastPicture, type MapHandle, type RecentMap, recentMaps } from '../model/recent'
import type { LandModel } from '../render/land-model'
import type { LandPicture } from '../terrain/land-picture'
import type { LandOptions, LandShape } from '../terrain/landscape'
import FeatureList from './FeatureList.vue'
import JoinField from './JoinField.vue'
import RangeField from './RangeField.vue'
import ShapeTile from './ShapeTile.vue'

/** What there is before a map is open. */
const props = defineProps<{ files: RustFiles; busy: { text: string; part: number } | null; making: MakingProgress | null; canBuild: boolean; problem: string; isRefused: boolean; isPlain: boolean; current: Omit<DraftInfo, 'time'> | null }>()
const emit = defineEmits<{ create: [options: LandOptions, parts: WorldParts | null, rust: { branch: TestBranch; makesLand: boolean } | null]; rules: [maker: 'editor' | 'rust']; compare: []; stop: []; open: [file: File | null, isFromInput?: boolean, handle?: MapHandle | null]; draft: []; back: []; join: [token: string] }>()

const options = reactive<LandOptions>({ size: 3000, seed: Math.floor(Math.random() * 100000), shape: 'island', mountains: 0.5, land: 0.6, biome: 'bands' })
const SHAPES: { id: LandShape; name: string; about: string }[] = [
  { id: 'island', name: 'Island', about: 'One big island with hills, mountains and beaches.' },
  { id: 'islands', name: 'Islands', about: 'Several pieces of land with water between them.' },
  { id: 'halves', name: 'Two lands', about: 'A strait cuts the land in two, with small islands in it.' },
  { id: 'bay', name: 'Bay', about: 'Land around a large, round bay.' },
  { id: 'volcano', name: 'Volcano', about: 'One high mountain in the middle, with a crater on top.' },
  { id: 'fjords', name: 'Fjords', about: 'Long, narrow arms of the sea reach far into the land.' },
  { id: 'flat', name: 'Flat', about: 'An even plate of land, to build on from nothing.' },
  { id: 'ocean', name: 'Ocean', about: 'Only water. Raise your own land out of it.' },
]
const PARTS: { id: keyof WorldParts; name: string }[] = [
  { id: 'monuments', name: 'Monuments' }, { id: 'roads', name: 'Roads' }, { id: 'rivers', name: 'Rivers' },
  { id: 'rails', name: 'Train tracks' }, { id: 'power', name: 'Power lines' }, { id: 'rocks', name: 'Cliffs and rocks' },
]
const parts = reactive<WorldParts>({ monuments: true, rivers: true, roads: true, rails: true, power: true, rocks: true })
const fills = computed(() => props.canBuild && options.shape !== 'ocean' && Object.values(parts).some(Boolean))
// ---------- Who makes it ----------

const hasRust = canUseRust()
/** Which Rust makes the map, or none of them. */
const maker = ref<TestBranch | ''>('')
const makesLand = ref(true)
const isRustLand = computed(() => !!maker.value && makesLand.value)
void readPlans()
const changes = computed(() => countChanges(plan.value))

const input = useTemplateRef('input')
const canPick = typeof window !== 'undefined' && 'showOpenFilePicker' in window
const hasApp = canDownload()
const isDownloaded = ref(false)
/** What went wrong here, before the editor had anything to do with it. */
const trouble = ref('')

// ---------- Maps there are already ----------

const draft = ref<DraftInfo | null>(null)
const recent = shallowRef<RecentMap[]>([])
/** Addresses of the kept pictures. */
const pictures = reactive(new Map<Blob, string>())
const pictureOf = (blob: Blob | null) => (blob && !pictures.has(blob) && pictures.set(blob, URL.createObjectURL(blob)), blob ? pictures.get(blob) : undefined)
/** The open map, or the one that was open last. */
const latest = computed(() => props.current ?? draft.value)

onMounted(async () => {
  void loadLastPicture()
  // The last map first: nothing else has to be read for it.
  ;[draft.value] = await Promise.all([draftInfo(), loadLastLand()])
  // The island is the map somebody was working on.
  if (latest.value && !hasPicked) visit(lastLand.value)
  isDeciding = false
  if (!visited.value) present()
  recent.value = await recentMaps()
})
onBeforeUnmount(() => {
  for (const x of pictures.values()) URL.revokeObjectURL(x)
})

function take() {
  const file = input.value?.files?.[0]
  if (file) emit('open', file, true)
  input.value!.value = ''
}

/** The files lie next to each other: the wheel goes along them. */
const slide = (event: WheelEvent) => ((event.currentTarget as Element).scrollLeft += event.deltaY)

async function forget() {
  await dropDraft()
  draft.value = null
  if (visited.value === lastLand.value) visit(null)
}

async function drop(map: RecentMap) {
  await forgetMap(map.key)
  recent.value = recent.value.filter((x) => x !== map)
}

async function openRecent(map: RecentMap) {
  trouble.value = ''
  void visitRecent(map)
  try {
    // After a restart the browser asks once more.
    if ((await map.handle.requestPermission?.({ mode: 'read' })) === 'denied') throw new Error('The browser wasn’t allowed to read the file.')
    emit('open', await map.handle.getFile(), false, map.handle)
  } catch (ex) {
    const isMissing = ex instanceof DOMException && ex.name === 'NotFoundError'
    trouble.value = isMissing ? `${map.handle.name} isn’t where it was. It was moved, renamed or deleted.` : (ex as Error).message
    if (isMissing) await drop(map)
  }
}

// ---------- A file dragged onto the page ----------

const isDropping = ref(false)
/** Each element under the pointer reports by itself. */
let entered = 0
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')

function dragIn(event: DragEvent) {
  if (!hasFiles(event)) return
  entered++
  isDropping.value = !props.busy
}

function dragOut(event: DragEvent) {
  if (hasFiles(event) && --entered <= 0) isDropping.value = !!(entered = 0)
}

async function dropFile(event: DragEvent) {
  isDropping.value = !!(entered = 0)
  const item = event.dataTransfer?.items[0] as (DataTransferItem & { getAsFileSystemHandle?(): Promise<(MapHandle & { kind: string }) | null> }) | undefined
  const file = event.dataTransfer?.files[0]
  if (!file || props.busy) return
  trouble.value = ''
  if (!/\.map$/i.test(file.name)) return void (trouble.value = `${file.name} isn’t a map. Rust’s maps end in .map.`)
  // Has to be asked for before anything else happens. With it the map saves into the same file, and can be opened again from here.
  const handle = await item?.getAsFileSystemHandle?.().catch(() => null)
  emit('open', file, false, handle?.kind === 'file' ? handle : null)
}

// ---------- The island ----------

/** Cells along each side: right away, once the settings rest, and in the small pictures. */
const QUICK = 160
const FINE = 640
const SMALL = 96
const stage = useTemplateRef('stage')
const page = useTemplateRef('page')
const clear = useTemplateRef('clear')
const small = shallowRef<Partial<Record<LandShape, LandPicture>>>({})
const facts = ref<{ land: number; highest: number } | null>(null)
const isShown = ref(false)
/** Nothing moves by itself. The system's own setting counts until someone picks here. */
const MOTION = 'carbon-map-editor-start-moves'
const isCalm = ref(false)
onMounted(() => {
  const picked = localStorage.getItem(MOTION)
  isCalm.value = picked ? picked === 'no' : matchMedia('(prefers-reduced-motion: reduce)').matches
})

function toggleMotion() {
  isCalm.value = !isCalm.value
  localStorage.setItem(MOTION, isCalm.value ? 'no' : 'yes')
  model?.rest(isCalm.value)
}

/** What the editor can do stands beside the island until someone hides it. */
const FEATURES = 'carbon-map-editor-start-features'
const hasFeatures = ref(true)
onMounted(() => (hasFeatures.value = localStorage.getItem(FEATURES) !== 'no'))

function toggleFeatures() {
  hasFeatures.value = !hasFeatures.value
  localStorage.setItem(FEATURES, hasFeatures.value ? 'yes' : 'no')
}

let model: LandModel | null = null
/** One for the model, and one for all that can wait. */
let painter: LandPainter | null = null
let helper: LandPainter | null = null
let isGone = false
let change: 'small' | 'land' | 'island' = 'small'
let resting: ReturnType<typeof setTimeout> | undefined
/** The island of the settings. */
let picture: LandPicture | null = null

/** The map that the island is made of, in place of the one of the settings. */
const visited = shallowRef<KeptLand | null>(null)
/** Until it is known whether there is a last map. */
let isDeciding = true
let hasPicked = false

/** Puts what is chosen on the model. */
function present(how: 'small' | 'land' | 'island' = 'small') {
  const land = visited.value ?? (picture && { picture, size: options.size })
  if (!land || isDeciding || props.making) return
  facts.value = { land: land.picture.land, highest: land.picture.highest }
  model?.show(land.picture, land.size, how)
}

/** Null goes back to the island of the settings. */
function visit(land: KeptLand | null) {
  if (land === visited.value) return
  visited.value = land
  isDeciding = false
  present('land')
}

async function visitRecent(map: RecentMap) {
  const land = await landOf(map.key)
  if (land && !props.making) visit(land)
}

/** Whoever stays on a map for a moment sees it as the island. The pointer only passing by changes nothing. */
let lingering: ReturnType<typeof setTimeout> | undefined
function linger(run: () => void) {
  clearTimeout(lingering)
  lingering = setTimeout(() => props.busy || run(), 220)
}
const leave = () => clearTimeout(lingering)

const isUsable = () => Number.isFinite(options.seed) && options.seed >= 0
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => place())

onMounted(async () => {
  painter = new LandPainter(show)
  helper = new LandPainter(show)
  paint()
  observer?.observe(page.value!)
  observer?.observe(clear.value!)
  await wake()
})
onBeforeUnmount(() => {
  isGone = true
  clearTimeout(resting)
  clearTimeout(lingering)
  observer?.disconnect()
  painter?.dispose()
  helper?.dispose()
  model?.dispose()
})

async function wake() {
  try {
    const { LandModel } = await import('../render/land-model')
    if (isGone || !stage.value || model) return
    model = new LandModel(stage.value, isCalm.value, () => (isShown.value = true))
    place()
    present()
    dress()
  } catch {
    // Without 3D graphics the small pictures still show what is what.
  }
}

/** With Rust's folder open, the island is made of what is in the game. */
function dress() {
  const { library, client } = props.files
  // Without some of it the island is only plainer.
  if (library.value && client.value) model?.dress(client.value).catch(() => {})
}
watch(() => props.files.library.value, (isOpen) => (isOpen ? dress() : void undress()))

/** The files were closed: a plain island takes the place of the one that is made of them, which gives back its memory. */
async function undress() {
  if (!model?.isDressed || isLeaving.value) return
  model.dispose()
  model = null
  isShown.value = false
  // A canvas that gave its context back never gets another one.
  round.value++
  await nextTick()
  await wake()
}

/** While a map is made there is nothing but the island. */
function place() {
  if (!model || !page.value || !clear.value) return
  const all = page.value.getBoundingClientRect()
  const free = clear.value.getBoundingClientRect()
  model.face(!!props.busy, all.top)
  model.place(props.busy ? { x: all.width * 0.06, y: all.height * 0.06, width: all.width * 0.88, height: all.height * 0.72 } : { x: free.x - all.x, y: free.y - all.y, width: free.width, height: free.height })
}

function paint() {
  if (!isUsable()) return
  painter?.ask('quick', options, QUICK)
  clearTimeout(resting)
  resting = setTimeout(() => {
    helper?.ask('fine', options, FINE)
    for (const { id } of SHAPES) helper?.ask(id, { ...options, shape: id }, SMALL)
  }, picture ? 260 : 0)
}

function show(land: LandPicture, id: string) {
  if (id !== 'quick' && id !== 'fine') return void (small.value = { ...small.value, [id]: land })
  // While a map is made the model shows that one.
  if (props.making) return
  picture = land
  if (visited.value) return
  present(id === 'quick' ? change : 'small')
  if (id === 'quick') change = 'small'
}

watch(options, () => {
  trouble.value = ''
  hasPicked = true
  // The new land comes in a moment, and the island flows right into that one.
  if (visited.value) change = change === 'small' ? 'land' : change
  visited.value = null
  paint()
})
watch(() => options.shape, () => change !== 'island' && (change = 'land'), { flush: 'sync' })
watch(() => options.seed, () => change !== 'island' && (change = 'land'), { flush: 'sync' })
watch(() => props.busy, (now, before) => !now !== !before && place(), { flush: 'post' })

// The world grows on the model while it is made.
watch(() => props.making, (now, before) => {
  if (now?.picture) {
    const { size = options.size } = now
    // What is there already doesn't rise out of the sea once more.
    model?.show(now.picture, size, !now.size || visited.value?.size === size ? 'small' : 'island')
  }
  if (now?.pins || now?.lines) model?.mark(now.lines ?? [], now.pins ?? [])
  // Stopped, or it didn't work out: back to the bare land.
  if (!now && before && !isLeaving.value) {
    model?.mark([], [])
    present()
    paint()
  }
})

function roll() {
  change = 'island'
  options.seed = Math.floor(Math.random() * 1000000)
}

const pickOf = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]

/** Any island at all, but one that is worth a look. */
function surprise() {
  const step = (from: number, to: number) => Math.round((from + Math.random() * (to - from)) * 20) / 20
  change = 'island'
  Object.assign(options, {
    seed: Math.floor(Math.random() * 1000000),
    shape: pickOf(SHAPES.filter((x) => x.id !== 'flat' && x.id !== 'ocean' && x.id !== options.shape)).id,
    mountains: step(0.15, 1),
    land: step(0.35, 0.95),
    size: pickOf([2000, 2500, 3000, 3500, 4000, 4500, 5000]),
    biome: Math.random() < 0.75 ? 'bands' : pickOf(BIOMES).index,
  } satisfies LandOptions)
}

/** The way out without the mouse, while a map is open. */
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !props.current || props.busy || (event.target as Element).matches('input, select')) return
  event.stopPropagation()
  emit('back')
}
onMounted(() => addEventListener('keydown', onKey, true))
onBeforeUnmount(() => removeEventListener('keydown', onKey, true))

// ---------- Turning it with the mouse ----------

let isTurning = false
const isFree = (event: Event) => !(event.target as Element).closest('.solid')

function grab(event: PointerEvent) {
  if (event.button !== 0 || !isFree(event) || !model) return
  isTurning = true
  model.grab()
  page.value!.setPointerCapture(event.pointerId)
}

function move(event: PointerEvent) {
  if (isTurning) return model?.drag(event.movementX, event.movementY)
  if (event.pointerType === 'mouse') model?.look((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1)
}

function letGo() {
  isTurning = false
  model?.letGo()
}

function zoom(event: WheelEvent) {
  // A page that is longer than the screen scrolls.
  const { scrollHeight, clientHeight } = page.value!
  if (!isFree(event) || scrollHeight > clientHeight + 1 || event.ctrlKey) return
  model?.zoomBy(Math.exp(event.deltaY * 0.001))
}

// ---------- Over to the editor ----------

const isLeaving = ref(false)
const still = useTemplateRef('still')

/** Leaves a picture of the island behind and gives the graphics card back. From then on only things move that go on while the page is busy. */
async function handOver() {
  if (model) {
    isLeaving.value = true
    const last = await model.still()
    last.className = 'last'
    still.value!.replaceChildren(last)
    model.dispose()
    model = null
  }
  isLeaving.value = true
  // The browser has to have drawn this before the map keeps it from drawing.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}

/** The editor couldn't open the map after all. */
async function comeBack() {
  if (!isLeaving.value) return
  isLeaving.value = isShown.value = false
  still.value?.replaceChildren()
  // A canvas that gave its context back never gets another one.
  round.value++
  await new Promise(requestAnimationFrame)
  await wake()
}

const round = ref(0)
defineExpose({ handOver, comeBack })

const when = (time: number) => {
  const minutes = Math.round((Date.now() - time) / 60_000)
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} minutes ago`
  const date = new Date(time)
  const clock = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days < 2) return `${days ? 'yesterday' : 'today'}, ${clock}`
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(days > 300 ? { year: 'numeric' } : {}) })
}
const metres = (size: number) => `${size.toLocaleString('en-US')} m`
const things = (count: number) => (count === 1 ? '1 object' : count ? `${count.toLocaleString('en-US')} objects` : 'no objects yet')
</script>

<template>
  <div class="start" :class="{ making: !!busy, leaving: isLeaving, shown: isShown, calm: isCalm }" @dragenter="dragIn" @dragleave="dragOut" @dragover.prevent @drop.prevent.stop="dropFile">
    <canvas :key="round" ref="stage" class="scene" aria-hidden="true" />
    <div ref="still" class="still" aria-hidden="true" />
    <div class="dim" />
    <div ref="page" class="page" :class="{ listed: hasFeatures }" @pointerdown="grab" @pointermove="move" @pointerup="letGo" @pointercancel="letGo" @wheel.passive="zoom" @scroll.passive="place">
      <header>
        <h1>Map Editor</h1>
        <p>Make a Rust map, or change one you have. Everything stays on this computer.</p>
        <p v-if="problem || trouble" class="problem solid" role="alert">{{ problem || trouble }}</p>
      </header>

      <FeatureList v-if="hasFeatures" class="able solid" :inert="!!busy" @close="toggleFeatures" />

      <div ref="clear" class="clear">
        <p v-if="facts && !busy" class="facts"><span v-if="visited && visited === lastLand && latest" class="whose">{{ latest.name }}</span><span><b>{{ facts.land.toFixed(1) }} km²</b> of land</span><span><b>{{ Math.round(facts.highest) }} m</b> at the highest</span><span class="turn">Drag to turn</span><button type="button" class="motion solid" :title="isCalm ? 'Let the sea, the clouds and the day move' : 'Stop everything that moves here'" @click="toggleMotion"><component :is="isCalm ? Play : Pause" :size="13" /> {{ isCalm ? 'Bring it to life' : 'Hold still' }}</button><button v-if="!hasFeatures" type="button" class="motion solid" @click="toggleFeatures"><ListChecks :size="13" /> What you can do here</button></p>
      </div>

      <section class="new solid" aria-label="New map" :inert="!!busy" @pointerenter="linger(() => visit(null))" @pointerleave="leave">
        <div class="row">
          <h2>New map</h2>
          <button type="button" class="surprise" title="Another island with other settings" @click="surprise"><Sparkles :size="14" /> Surprise me</button>
        </div>
        <label v-if="hasRust" class="named maker">Made by
          <select v-model="maker" class="field"><option value="">This editor, in seconds</option><option value="public">Rust, public branch</option><option value="release">Rust, release branch</option><option value="staging">Rust, staging branch</option></select>
        </label>
        <template v-if="maker">
          <label class="check"><input v-model="makesLand" type="checkbox" /> Rust makes the land too</label>
          <p class="hint">{{ makesLand ? 'Without changes it’s the map any server makes from this size and seed.' : 'Rust fills the land you pick here.' }} It takes about a minute. The first time, Rust’s server downloads: about 3 GB, 9 GB on the disk.</p>
        </template>
        <div v-if="!isRustLand" class="shapes" role="group" aria-label="Shape of the land">
          <ShapeTile v-for="x in SHAPES" :key="x.id" :name="x.name" :about="x.about" :picture="small[x.id] ?? null" :size="options.size" :is-picked="options.shape === x.id" :is-calm="isCalm" @pick="options.shape = x.id" />
        </div>
        <div class="fields">
          <RangeField v-model="options.size" label="Size" :min="1000" :max="6000" :step="250" unit="m" />
          <template v-if="options.shape !== 'ocean' && !isRustLand">
            <RangeField v-model="options.land" label="How much land" :min="0" :max="1" :step="0.05" :scale="100" unit="%" />
            <RangeField v-if="options.shape !== 'flat'" v-model="options.mountains" label="Mountains" :min="0" :max="1" :step="0.05" :scale="100" unit="%" />
          </template>
        </div>
        <div class="pair">
          <label v-if="!maker" class="named">Biomes
            <select v-model="options.biome" class="field"><option value="bands">All, from south to north</option><option v-for="x in BIOMES" :key="x.index" :value="x.index">{{ x.name }} everywhere</option></select>
          </label>
          <div class="named"><label for="land-seed">Seed</label>
            <span class="seed"><input id="land-seed" v-model.number="options.seed" class="field" type="number" min="0" step="1" /><button type="button" class="button" title="Another island with the same settings" aria-label="Another island" @click="roll"><Dices :size="17" /></button></span>
          </div>
        </div>
        <div v-if="options.shape !== 'ocean' || isRustLand">
          <p class="label">Put on the land</p>
          <div v-if="canBuild || maker" class="parts"><label v-for="x in PARTS" :key="x.id" class="check"><input v-model="parts[x.id]" type="checkbox" /> {{ x.name }}</label></div>
          <p v-else class="hint">{{ files.step.value || files.library.value ? 'Rust’s folder is opening. After that the editor can fill the land with monuments, roads and everything else.' : 'Open Rust’s folder, and the editor can fill the land with monuments, roads and everything else.' }}</p>
          <button v-if="canBuild" type="button" class="button small rules" @click="emit('rules', maker ? 'rust' : 'editor')"><SlidersHorizontal :size="14" /> Rules and monuments<em v-if="changes">{{ changes }} {{ changes === 1 ? 'change' : 'changes' }}</em></button>
        </div>
        <button type="button" class="button primary create" @click="maker ? emit('create', { ...options }, { ...parts }, { branch: maker, makesLand }) : emit('create', { ...options }, fills ? { ...parts } : null, null)"><Mountain :size="17" /> Create map</button>
      </section>

      <div class="shelf" :inert="!!busy">
        <section v-if="latest" class="card last-map solid" @pointerenter="linger(() => lastLand && visit(lastLand))" @pointerleave="leave">
          <button type="button" class="open" :title="current ? 'Back to the open map (Esc)' : 'Go on where you stopped'" @click="current ? emit('back') : emit('draft')">
            <span class="view"><img v-if="lastPicture" :src="pictureOf(lastPicture)" alt="" /><Mountain v-else :size="30" /></span>
            <span class="about">
              <strong>{{ latest.name }}</strong>
              <small>{{ current ? 'Open now' : draft ? `Last project, ${when(draft.time)}` : '' }}</small>
              <span>{{ metres(latest.size) }}, {{ things(latest.objects) }}</span>
              <span v-if="!current && draft?.isChanged">Has changes that aren’t in a file yet</span>
              <em class="button small">{{ current ? 'Back to it' : 'Continue' }} <ArrowRight :size="15" /></em>
            </span>
          </button>
          <button v-if="!current" type="button" class="icon remove" title="Delete the copy kept in this browser" aria-label="Delete the copy kept in this browser" @click="forget"><Trash2 :size="14" /></button>
        </section>

        <section class="card files solid" :class="{ filled: recent.length }">
          <h2>Open a map</h2>
          <ul v-if="recent.length" aria-label="Files you had open" @wheel.passive="slide">
            <li v-for="x in recent" :key="x.key" @pointerenter="linger(() => visitRecent(x))" @pointerleave="leave">
              <button type="button" class="file" :title="`${x.handle.name}, ${metres(x.size)}, ${things(x.objects)}`" @click="openRecent(x)">
                <span class="view"><img v-if="x.picture" :src="pictureOf(x.picture)" alt="" /><Mountain v-else :size="20" /></span>
                <span class="about"><strong>{{ x.name }}</strong><span>{{ metres(x.size) }}, {{ when(x.time) }}</span></span>
              </button>
              <button type="button" class="icon remove" :title="`Take ${x.name} off this list. The file stays`" :aria-label="`Take ${x.name} off this list`" @click="drop(x)"><X :size="13" /></button>
            </li>
          </ul>
          <p v-else>Any <code>.map</code> file, from the game or a map maker. You can also drop it anywhere here.</p>
          <p v-if="isRefused" role="status">
            Did the browser say the folder contains system files? It does that for anything in Program Files, where Steam keeps Rust’s maps.
            <button type="button" class="link" @click="input?.click()">Pick it the other way</button>, or drop the file here. The first time you save, you choose where the changed map goes, outside of Program Files.
          </p>
          <p v-else-if="isPlain && canPick" class="fine">
            For a map outside of Program Files, <button type="button" class="link" @click="emit('open', null)">pick it so it saves into the same file</button>.
          </p>
          <button type="button" class="button small" @click="canPick && !isPlain ? emit('open', null) : input?.click()"><FileUp :size="15" /> Choose a file</button>
          <button type="button" class="link compare" @click="emit('compare')"><GitCompare :size="14" /> Compare two maps</button>
          <input ref="input" type="file" accept=".map" hidden @change="take" />
        </section>

        <section class="card together solid">
          <h2>Join someone</h2>
          <p>Edit a map together, with a link from whoever shares it.</p>
          <JoinField @join="(token) => emit('join', token)" />
        </section>

        <section class="card models solid">
          <h2>Rust’s own models</h2>
          <p v-if="files.library.value" class="state good"><CircleCheck :size="15" /> <span><b>{{ files.folder.value }}</b> is open, so everything looks like in the game.</span></p>
          <p v-else-if="files.step.value" class="state"><LoaderCircle :size="15" class="busy-icon" /> <span>Opening {{ files.folder.value }}</span></p>
          <p v-else>Pick the folder Rust is installed in to see objects the way the game shows them, and to place new ones.</p>
          <FolderPicker v-if="!files.step.value" :files="files" />
          <p v-if="files.error.value" class="problem" role="alert">{{ files.error.value }}</p>
        </section>

        <aside v-if="hasApp" class="card windows solid" aria-label="Carbon Suite, the app">
          <h2>Carbon Suite</h2>
          <p v-if="isDownloaded" role="status">It’s downloading. Unzip it and open Carbon Suite. If Windows doesn’t know it, pick More info, then Run anyway.</p>
          <p v-else>This and all other tools in one app for Windows. Works without internet.</p>
          <a class="button small" :href="DOWNLOAD" @click="isDownloaded = true"><Download :size="15" /> Download</a>
        </aside>
      </div>
    </div>

    <div v-if="busy" class="work" role="status">
      <p><b>{{ busy.text }}</b><button v-if="making && !making.size" type="button" class="button small" @click="emit('stop')">Stop</button></p>
      <div class="bar"><i v-if="busy.part" :style="{ transform: `scaleX(${busy.part})` }" /><i v-else class="unknown" /></div>
    </div>
    <div v-if="isDropping" class="drop"><p><FolderOpen :size="26" /><b>Drop the map to open it</b><span>The file stays on this computer</span></p></div>
  </div>
</template>

<style scoped>
.start {
  --columns: 42% minmax(0, 1fr);
  --control: 28px;
  --behind: rgb(26 28 24 / 0.93);
  position: absolute;
  inset: 0;
  z-index: 5;
  overflow: hidden;
  background: linear-gradient(#26343a, #122a33 40%, #0c2029);
  font-size: 14px;
}

.scene,
.still,
.dim {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.scene {
  opacity: 0;
  transition: opacity 0.6s;
}

.shown .scene {
  opacity: 1;
}

.still {
  overflow: hidden;
  pointer-events: none;
}

.still :deep(.last) {
  display: block;
  width: 100%;
  height: 100%;
}

/* The words have to stay readable by day. */
.dim {
  background: linear-gradient(rgb(10 18 20 / 0.62), transparent 26%), linear-gradient(0deg, rgb(8 18 22 / 0.5), transparent 34%);
  pointer-events: none;
  transition: opacity 0.4s;
}

.page {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template: auto minmax(240px, 1fr) auto / minmax(0, 1fr) 356px;
  grid-template-areas: 'head new' 'clear new' 'shelf new';
  gap: 16px clamp(20px, 2.4vw, 48px);
  padding: clamp(16px, 2.6vh, 34px) clamp(18px, 2.2vw, 48px);
  overflow-y: auto;
  cursor: grab;
  scrollbar-width: thin;
  touch-action: pan-y;
  user-select: none;
}

.page.listed {
  grid-template-columns: minmax(0, 560px) minmax(0, 1fr) 356px;
  grid-template-areas: 'head head new' 'able clear new' 'shelf shelf new';
}

.able {
  grid-area: able;
  align-self: start;
  max-height: 100%;
}

.page:active {
  cursor: grabbing;
}

.solid {
  cursor: auto;
}

header {
  grid-area: head;
  text-shadow: 0 1px 12px rgb(0 0 0 / 0.55);
}

h1 {
  font-size: clamp(28px, 2.6vw, 46px);
  font-stretch: 114%;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.025em;
}

header p {
  margin: 7px 0 0;
  color: #dcddd4;
  font-size: 16px;
}

header .problem {
  width: fit-content;
  max-width: 60ch;
  padding: 8px 12px;
  background: var(--behind);
  color: var(--warn);
  font-size: 14px;
  text-shadow: none;
}

.clear {
  grid-area: clear;
  display: flex;
  align-items: end;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
  margin: 0;
  color: #cfd3cc;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.7);
}

.facts b {
  color: #fff;
  font-weight: 600;
}

.facts .whose {
  max-width: 26ch;
  overflow: hidden;
  color: var(--listed);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.facts .turn {
  opacity: 0.7;
}

.motion {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: -4px 0;
  padding: 3px 10px;
  background: rgb(10 18 20 / 0.5);
  color: #e6e8e2;
  text-shadow: none;
  transition: background 0.15s;
}

.motion:hover {
  background: rgb(10 18 20 / 0.8);
}

.new,
.card {
  border: 1px solid rgb(255 255 255 / 0.08);
  background: var(--behind);
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.28);
}

.new {
  grid-area: new;
  display: grid;
  align-content: start;
  align-self: center;
  gap: 13px;
  padding: 15px 16px 16px;
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 640;
  line-height: 1.3;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.surprise {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 11px;
  background: var(--ember-tint);
  color: var(--listed);
  font-size: 13px;
  font-weight: 560;
  transition: background 0.15s;
}

.surprise:hover {
  background: var(--picked);
  color: #fff;
}

.surprise:active svg {
  transform: rotate(90deg) scale(1.2);
}

.surprise svg {
  transition: transform 0.3s var(--ease);
}

.shapes {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 7px 6px;
}

.fields {
  display: grid;
  gap: 7px;
}

.named {
  display: grid;
  gap: 4px;
  color: var(--muted);
}

.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.field,
.seed .button {
  width: 100%;
  min-height: 32px;
  padding-block: 3px;
  font-size: 13.5px;
}

.seed {
  display: flex;
  gap: 5px;
}

.seed .button {
  width: auto;
  padding: 0 9px;
}

.seed svg {
  transition: transform 0.25s var(--ease);
}

.seed .button:active svg {
  transform: rotate(80deg);
}

.parts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 12px;
  margin-top: 6px;
}

.label,
.hint {
  margin: 0;
  color: var(--muted);
}

.hint {
  font-size: 13px;
  line-height: 1.45;
}

.start .button.primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ember-deep) 82%, #fff);
}

.rules {
  gap: 7px;
  width: 100%;
  margin-top: 9px;
}

.rules em {
  margin-left: auto;
  color: var(--listed);
  font-style: normal;
}

.compare {
  display: flex;
  align-items: center;
  gap: 6px;
}

.create {
  gap: 8px;
  min-height: 42px;
  font-size: 15.5px;
}

.shelf {
  grid-area: shelf;
  display: flex;
  align-items: stretch;
  gap: 12px;
}

/* A title at the top, a button at the bottom, on one line in all of them. */
.card {
  position: relative;
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
  min-width: 0;
  min-height: 134px;
  max-width: 350px;
  padding: 13px 15px 15px;
}

.card > .button,
.card :deep(.actions),
.open .button {
  margin-top: auto;
}

.card p {
  margin: 0;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.card > p:last-of-type {
  margin-bottom: 6px;
}

.last-map {
  flex-grow: 1.35;
  max-width: 430px;
  padding: 0;
}

.open {
  display: flex;
  flex: 1;
  align-items: stretch;
  width: 100%;
  text-align: left;
}

.view {
  display: grid;
  flex: none;
  place-items: center;
  overflow: hidden;
  background: #46597a;
  color: rgb(255 255 255 / 0.5);
}

.view img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.4s var(--ease);
}

.open .view {
  position: relative;
  width: 42%;
  max-width: 184px;
}

/* As high as the card, whatever the picture is. */
.open .view img {
  position: absolute;
  inset: 0;
}

.open:hover .view img,
.file:hover .view img {
  transform: scale(1.05);
}

.about {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.about strong {
  max-width: 100%;
  overflow: hidden;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.open .about {
  padding: 13px 15px 15px;
}

.open strong {
  margin-bottom: 6px;
  font-size: 16px;
  font-weight: 640;
  line-height: 1.3;
}

.open small {
  display: block;
  color: var(--listed);
  font-size: inherit;
}

.open small::first-letter {
  text-transform: uppercase;
}

.open small,
.open .about > span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.open .about > span:last-of-type {
  margin-bottom: 8px;
}

.open .button {
  font-style: normal;
}

.open em svg {
  transition: transform 0.2s var(--ease);
}

.open:hover em svg {
  transform: translateX(3px);
}

.file:hover {
  background: rgb(255 255 255 / 0.05);
}

.remove {
  position: absolute;
  top: 6px;
  right: 6px;
  opacity: 0;
}

.last-map:hover .remove,
li:hover .remove,
.remove:focus-visible {
  opacity: 1;
}

@media (hover: none) {
  .remove {
    opacity: 1;
  }
}

.files.filled {
  flex-grow: 1.7;
  max-width: 620px;
}

ul {
  display: flex;
  gap: 6px;
  width: 100%;
  margin: 2px 0 8px;
  padding: 0;
  overflow: auto hidden;
  list-style: none;
  scrollbar-width: none;
  mask: linear-gradient(90deg, #000 calc(100% - 26px), transparent);
}

li {
  position: relative;
  flex: 0 0 186px;
}

li:last-child {
  margin-right: 20px;
}

.file {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 9px;
  background: rgb(255 255 255 / 0.025);
  text-align: left;
}

.file .view {
  width: 60px;
  height: 45px;
}

.file .about {
  padding-right: 6px;
  font-size: 12.5px;
}

.file .about span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.models {
  flex-grow: 1.6;
  max-width: 520px;
}

.models :deep(.actions) {
  width: 100%;
}

/* What there is to know comes before the button. */
.models :deep(.refused) {
  order: -1;
  max-width: none;
}

.windows {
  max-width: 270px;
}

.together form {
  width: 100%;
  margin-top: auto;
}

.state {
  display: flex;
  gap: 7px;
}

.state svg {
  flex: none;
  margin-top: 2px;
}

.state b {
  color: var(--text);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.good svg {
  color: var(--ember);
}

.busy-icon {
  animation: turn 1.1s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

.link {
  color: var(--text);
  text-decoration: underline;
}

.card .problem {
  color: var(--warn);
}

/* What isn't needed goes, and the island has all the room. */
header,
.new,
.able,
.shelf,
.facts {
  transition: opacity 0.35s, transform 0.45s var(--ease);
}

.making .page {
  overflow: hidden;
}

.making .new,
.leaving .new {
  opacity: 0;
  transform: translateX(40px);
  pointer-events: none;
}

.making .able,
.leaving .able {
  opacity: 0;
  transform: translateX(-40px);
  pointer-events: none;
}

.making .shelf,
.leaving .shelf {
  opacity: 0;
  transform: translateY(40px);
  pointer-events: none;
}

.leaving header,
.leaving .facts,
.leaving .dim,
.leaving .work {
  opacity: 0;
}

.work {
  position: absolute;
  bottom: clamp(28px, 8vh, 90px);
  left: 50%;
  width: min(440px, calc(100% - 40px));
  padding: 13px 16px 15px;
  border: 1px solid rgb(255 255 255 / 0.08);
  background: var(--behind);
  transform: translateX(-50%);
  transition: opacity 0.3s;
}

.work p {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 30px;
  margin: 0;
}

.work b {
  font-weight: 600;
}

.bar {
  height: 4px;
  margin-top: 8px;
  overflow: hidden;
  background: var(--line-strong);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.35s;
}

.bar .unknown {
  width: 30%;
  animation: pass 1.6s ease-in-out infinite;
}

@keyframes pass {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(334%);
  }
}

.drop {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 14px;
  background: rgb(12 20 14 / 0.76);
  pointer-events: none;
}

.drop::before {
  position: absolute;
  inset: 14px;
  border: 2px dashed var(--ember);
  content: '';
}

.drop p {
  display: grid;
  justify-items: center;
  gap: 6px;
  margin: 0;
  color: #dcddd4;
  font-size: 15px;
}

.drop svg {
  color: var(--ember);
}

.drop b {
  color: #fff;
  font-size: 24px;
  font-weight: 640;
}

@media (min-width: 2200px) {
  .page {
    grid-template-columns: minmax(0, 1fr) 392px;
  }

  .page.listed {
    grid-template-columns: minmax(0, 620px) minmax(0, 1fr) 392px;
  }
}

/* No room beside the island: the list is further down. */
@media (max-width: 1580px), (max-height: 900px) {
  .page.listed {
    grid-template: auto minmax(max(240px, 100vh - 400px), 1fr) auto auto / minmax(0, 1fr) 356px;
    grid-template-areas: 'head new' 'clear new' 'shelf new' 'able able';
  }

  .able {
    max-height: none;
  }
}

/* Little room: only what it is and the button. */
@media (max-width: 1580px) {
  .windows {
    flex: 0 0 142px;
  }

  .windows p:not([role]) {
    display: none;
  }

  .shelf {
    gap: 10px;
  }

  .card {
    padding: 11px 13px 13px;
  }

  .last-map {
    flex-grow: 1.6;
    padding: 0;
  }

  .open .about {
    padding: 11px 13px 13px;
  }

  .open .view {
    width: 31%;
  }
}

@media (max-width: 1180px) {
  .page,
  .page.listed {
    grid-template-columns: minmax(0, 1fr) 316px;
    gap: 12px 16px;
  }

  .shelf {
    flex-wrap: wrap;
  }

  .card,
  .files.filled {
    flex: 1 1 220px;
    max-width: none;
  }

  .windows {
    flex-grow: 0;
    flex-basis: 142px;
  }
}

@media (max-width: 820px) {
  .page,
  .page.listed {
    grid-template: auto 44vh auto auto auto / minmax(0, 1fr);
    grid-template-areas: 'head' 'clear' 'new' 'shelf' 'able';
  }

  .card,
  .files.filled {
    flex-basis: 100%;
    min-height: 0;
  }
}

.calm *,
.calm .still :deep(.last) {
  transition: none;
  animation: none;
}
</style>
