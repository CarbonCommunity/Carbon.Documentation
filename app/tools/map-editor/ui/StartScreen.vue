<script setup lang="ts">
import { Dices, Download, FileUp, FolderOpen, History, Trash2 } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'
import FolderPicker from '../../rust-files/FolderPicker.vue'
import type { RustFiles } from '../../rust-files/use-rust-files'
import { LandPainter } from '../format/files'
import type { MakingProgress } from '../format/worker'
import type { WorldParts } from '../generate/world'
import { canDownload, DOWNLOAD } from '../model/desktop'
import { type DraftInfo, draftInfo, dropDraft } from '../model/draft'
import { BIOMES } from '../model/layers'
import type { LandModel } from '../render/land-model'
import type { LandPicture } from '../terrain/land-picture'
import type { LandOptions, LandShape } from '../terrain/landscape'
import JoinField from './JoinField.vue'
import RangeField from './RangeField.vue'

/** What there is before a map is open. */
const props = defineProps<{ files: RustFiles; busy: { text: string; part: number } | null; making: MakingProgress | null; canBuild: boolean; problem: string; isRefused: boolean; isPlain: boolean; canGoBack: boolean }>()
const emit = defineEmits<{ create: [options: LandOptions, parts: WorldParts | null]; stop: []; open: [file: File | null, isFromInput?: boolean]; draft: []; back: []; join: [token: string] }>()

const options = reactive<LandOptions>({ size: 3000, seed: Math.floor(Math.random() * 100000), shape: 'island', mountains: 0.5, land: 0.6, biome: 'bands' })
const SHAPES: { id: LandShape; name: string; about: string }[] = [
  { id: 'island', name: 'Island', about: 'One big island with hills, mountains and beaches.' },
  { id: 'islands', name: 'Islands', about: 'Several pieces of land with water between them.' },
  { id: 'flat', name: 'Flat', about: 'An even plate of land, to build on from nothing.' },
  { id: 'ocean', name: 'Ocean', about: 'Only water. Raise your own land out of it.' },
]
const PARTS: { id: keyof WorldParts; name: string }[] = [
  { id: 'monuments', name: 'Monuments' }, { id: 'roads', name: 'Roads' }, { id: 'rivers', name: 'Rivers' },
  { id: 'rails', name: 'Train tracks' }, { id: 'power', name: 'Power lines' }, { id: 'rocks', name: 'Cliffs and rocks' },
]
const parts = reactive<WorldParts>({ monuments: true, rivers: true, roads: true, rails: true, power: true, rocks: true })
const fills = computed(() => props.canBuild && options.shape !== 'ocean' && Object.values(parts).some(Boolean))
const draft = ref<DraftInfo | null>(null)
const input = useTemplateRef('input')
const canPick = typeof window !== 'undefined' && 'showOpenFilePicker' in window
onMounted(async () => (draft.value = await draftInfo()))
const hasApp = canDownload()
const isDownloaded = ref(false)

function take() {
  const file = input.value?.files?.[0]
  if (file) emit('open', file, true)
  input.value!.value = ''
}

async function forget() {
  await dropDraft()
  draft.value = null
}

// ---------- The island next to the settings ----------

/** Cells along each side of the model, and of the small pictures of the shapes. */
const CELLS = 256
const SMALL = 64
const stage = useTemplateRef('stage')
const small = ref<Partial<Record<LandShape, string>>>({})
const facts = ref<{ land: number; highest: number } | null>(null)
let model: LandModel | null = null
let painter: LandPainter | null = null
let isGone = false

const isUsable = () => Number.isFinite(options.seed) && options.seed >= 0

onMounted(async () => {
  painter = new LandPainter(show)
  paint()
  try {
    const { LandModel } = await import('../render/land-model')
    if (isGone || !stage.value) return
    model = new LandModel(stage.value)
    if (latest) show(latest, 'model')
  } catch {
    // Without 3D graphics the small pictures still show what is what.
  }
})
onBeforeUnmount(() => {
  isGone = true
  painter?.dispose()
  model?.dispose()
})

let latest: LandPicture | null = null

function paint() {
  if (!isUsable()) return
  painter?.ask('model', options, CELLS)
  for (const { id } of SHAPES) if (id !== 'ocean') painter?.ask(id, { ...options, shape: id }, SMALL)
}

function show(picture: LandPicture, id: string) {
  if (id !== 'model') return void (small.value[id as LandShape] = flatPicture(picture))
  latest = picture
  facts.value = { land: picture.land, highest: picture.highest }
  model?.show(picture, options.size)
}

/** Seen from above, with nothing where the sea is. */
function flatPicture({ res, heights, colors }: LandPicture) {
  const cells = res - 1
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = cells
  const context = canvas.getContext('2d')!
  const image = context.createImageData(cells, cells)
  for (let z = 0; z < cells; z++) {
    for (let x = 0; x < cells; x++) {
      const from = z * cells + x
      const to = ((cells - 1 - z) * cells + x) * 4
      const height = heights[z * res + x]
      image.data.set([colors[from * 4], colors[from * 4 + 1], colors[from * 4 + 2], Math.min(255, Math.max(0, height * 130 + 60))], to)
    }
  }
  context.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

watch(options, paint)

// The world grows on the model while it is made.
watch(() => props.making, (now, before) => {
  if (now?.picture) model?.show((latest = now.picture), now.size ?? options.size)
  if (now?.pins || now?.lines) model?.mark(now.lines ?? [], now.pins ?? [])
  // Stopped, or it didn't work out: back to the bare land.
  if (!now && before) {
    model?.mark([], [])
    paint()
  }
})

function roll() {
  options.seed = Math.floor(Math.random() * 1000000)
}

const when = (time: number) => new Date(time).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="start">
    <div class="inner">
      <header>
        <div>
          <h1>Map Editor</h1>
          <p>Make a Rust map, or change one you have. Everything stays on this computer.</p>
          <button v-if="canGoBack" type="button" class="button small quiet" @click="emit('back')">Back to the open map</button>
        </div>
        <aside v-if="hasApp" class="offer" aria-label="The Map Editor as an app">
          <!-- Bound, so the build of the app doesn't look for a file only the site has. -->
          <img :src="'/icon.svg'" alt="" width="34" height="34" />
          <p v-if="isDownloaded" role="status"><b>It’s downloading</b>Unzip it and open Carbon Map Editor. If Windows doesn’t know it, pick More info, then Run anyway.</p>
          <p v-else><b>Also an app for Windows</b>Nothing to install. Works without internet and updates itself.</p>
          <a class="button small" :href="DOWNLOAD" @click="isDownloaded = true"><Download :size="15" /> Download</a>
        </aside>
      </header>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <section class="new">
        <div class="stage">
          <canvas ref="stage" aria-hidden="true" />
          <div v-if="busy" class="busy" role="status"><p>{{ busy.text }} <button v-if="making && !making.size" type="button" class="link" @click="emit('stop')">Stop</button></p><div class="bar"><i :style="{ transform: `scaleX(${busy.part || 0.02})` }" /></div></div>
          <p v-else-if="facts" class="facts"><b>{{ facts.land.toFixed(1) }} km²</b> of land <b>{{ Math.round(facts.highest) }} m</b> at the highest</p>
        </div>
        <div class="settings" :inert="!!busy">
          <h2>New map</h2>
          <div class="shapes" role="group" aria-label="Shape of the land">
            <button v-for="x in SHAPES" :key="x.id" type="button" :title="x.about" :aria-pressed="options.shape === x.id" @click="options.shape = x.id"><span><img v-if="small[x.id]" :src="small[x.id]" alt="" /></span>{{ x.name }}</button>
          </div>
          <RangeField v-model="options.size" label="Size" :min="1000" :max="6000" :step="250" unit="m" />
          <template v-if="options.shape !== 'ocean'">
            <RangeField v-model="options.land" label="How much land" :min="0" :max="1" :step="0.05" :scale="100" unit="%" />
            <RangeField v-if="options.shape !== 'flat'" v-model="options.mountains" label="Mountains" :min="0" :max="1" :step="0.05" :scale="100" unit="%" />
          </template>
          <div class="pair">
            <label class="named">Biomes
              <select v-model="options.biome" class="field"><option value="bands">All, from south to north</option><option v-for="x in BIOMES" :key="x.index" :value="x.index">{{ x.name }} everywhere</option></select>
            </label>
            <div class="named"><label for="land-seed">Seed</label>
              <span class="seed"><input id="land-seed" v-model.number="options.seed" class="field" type="number" min="0" step="1" /><button type="button" class="button" title="Another island" aria-label="Another island" @click="roll"><Dices :size="17" /></button></span>
            </div>
          </div>
          <div v-if="options.shape !== 'ocean'" class="world">
            <p class="label">Put on the land</p>
            <div v-if="canBuild" class="parts"><label v-for="x in PARTS" :key="x.id" class="check"><input v-model="parts[x.id]" type="checkbox" /> {{ x.name }}</label></div>
            <p v-else class="hint">{{ files.step.value || files.library.value ? 'Opening Rust’s folder. After that the editor can fill the land with monuments, roads and everything else.' : 'Open Rust’s folder below, and the editor can fill the land with monuments, roads and everything else.' }}</p>
          </div>
          <button type="button" class="button primary" @click="emit('create', { ...options }, fills ? { ...parts } : null)">Create map</button>
        </div>
      </section>
      <div class="others" :inert="!!busy">
        <section>
          <h2>Open a map</h2>
          <p>Any <code>.map</code> file works, from the game’s own generator or a map maker. Parts the editor doesn’t know are kept as they are.</p>
          <button type="button" class="button small" @click="canPick && !isPlain ? emit('open', null) : input?.click()"><FileUp :size="15" /> Choose a file</button>
          <p v-if="isRefused" role="status">
            Did the browser say the folder contains system files? It does that for anything in Program Files, where Steam keeps Rust’s maps.
            <button type="button" class="link" @click="input?.click()">Pick it the other way</button>, or drop the file on this page. The first time you save, you choose where the changed map goes, outside of Program Files.
          </p>
          <p v-else-if="isPlain && canPick">
            The first time you save, you choose where the changed map goes. For a map outside of Program Files,
            <button type="button" class="link" @click="emit('open', null)">pick it so it saves into the same file</button>.
          </p>
          <input ref="input" type="file" accept=".map" hidden @change="take" />
        </section>
        <section v-if="draft && !canGoBack">
          <h2>Go on where you stopped</h2>
          <p><strong>{{ draft.name }}</strong>, {{ draft.size.toLocaleString('en-US') }} m, {{ draft.objects.toLocaleString('en-US') }} objects. Kept in this browser on {{ when(draft.time) }}.</p>
          <div class="row">
            <button type="button" class="button small" @click="emit('draft')"><History :size="15" /> Open it</button>
            <button type="button" class="button small quiet" @click="forget"><Trash2 :size="15" /> Delete</button>
          </div>
        </section>
        <section>
          <h2>Join someone</h2>
          <p>With an invite link you edit a map together with whoever shares it. They get it under Share in their editor.</p>
          <JoinField @join="(token) => emit('join', token)" />
        </section>
        <section>
          <h2>Rust’s own models</h2>
          <p v-if="files.library.value"><FolderOpen :size="15" class="inline" /> {{ files.folder.value }} is open, so objects look the way they do in the game.</p>
          <p v-else-if="files.step.value">Opening {{ files.folder.value }}</p>
          <p v-else>Pick the folder Rust is installed in to see every object the way it looks in the game, and to place new ones. Without it, objects are plain blocks.</p>
          <FolderPicker v-if="!files.step.value" :files="files" />
          <p v-if="files.error.value" class="problem" role="alert">{{ files.error.value }}</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.start {
  --control: 30px;
  --behind: var(--bg);
  position: absolute;
  inset: 0;
  z-index: 5;
  overflow-y: auto;
  background: var(--bg);
  font-size: 14.5px;
}

.inner {
  display: grid;
  gap: 24px;
  max-width: 1320px;
  margin: 0 auto;
  padding: clamp(18px, 3.5vh, 44px) 28px 40px;
}

h1 {
  font-size: clamp(28px, 3.4vw, 40px);
  font-stretch: 114%;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.025em;
}

header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px 36px;
}

.offer {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--surface);
}

.offer p {
  flex: 1;
  max-width: 270px;
  margin: 0;
  font-size: 13.5px;
  line-height: 1.4;
}

.offer b {
  display: block;
  color: var(--text);
  font-size: 14.5px;
  font-weight: 640;
}

.offer .button {
  margin: 0;
}

header p {
  margin: 8px 0 0;
  color: var(--muted);
  font-size: 16px;
}

header .button {
  margin: 8px 0 0 -12px;
}

.new {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 348px;
  gap: 36px;
}

.stage {
  position: relative;
  min-height: clamp(360px, 56vh, 620px);
}

.stage canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: pan-y;
}

.stage canvas:active {
  cursor: grabbing;
}

.facts,
.busy {
  position: absolute;
  bottom: 0;
  left: 0;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.facts b {
  color: var(--text);
  font-weight: 600;
}

.facts b + b {
  margin-left: 14px;
}

.busy {
  width: min(360px, 100%);
}

.bar {
  height: 3px;
  margin-top: 8px;
  background: var(--line-strong);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

.settings,
.others section {
  display: grid;
  gap: 12px;
  align-content: start;
}

.settings[inert],
.others[inert] {
  opacity: 0.45;
}

h2 {
  font-size: 17px;
  font-weight: 640;
}

.others {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 24px 40px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}

.others p {
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
}

.shapes {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.shapes button {
  display: grid;
  gap: 5px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

.shapes span {
  overflow: hidden;
  aspect-ratio: 1;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: #14404f;
}

.shapes img {
  display: block;
  width: 100%;
  height: 100%;
  transition: transform 0.35s var(--ease);
}

.shapes button:hover {
  color: var(--text);
}

.shapes button:hover img {
  transform: scale(1.14);
}

.shapes button[aria-pressed='true'] {
  color: var(--text);
  font-weight: 600;
}

.shapes button[aria-pressed='true'] span {
  border-color: var(--ember);
  box-shadow: 0 0 0 1px var(--ember);
}

.parts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px 12px;
  margin-top: 7px;
}

.label {
  color: var(--muted);
}

.hint {
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.link {
  color: var(--text);
  text-decoration: underline;
  pointer-events: auto;
}

.field,
.seed .button {
  min-height: 34px;
  padding-block: 4px;
  font-size: 14px;
}

.named {
  display: grid;
  gap: 5px;
  color: var(--muted);
}

.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.seed {
  display: flex;
  gap: 5px;
}

.seed .button {
  padding: 0 9px;
}

.seed .button:active svg {
  transform: rotate(80deg);
}

.seed svg {
  transition: transform 0.25s var(--ease);
}

.others .button {
  justify-self: start;
}

.row {
  display: flex;
  gap: 8px;
}

.inline {
  display: inline;
  vertical-align: -2px;
}

.problem {
  color: var(--warn);
}

@media (max-width: 900px) {
  .new {
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }

  .stage {
    min-height: 300px;
  }
}
</style>
