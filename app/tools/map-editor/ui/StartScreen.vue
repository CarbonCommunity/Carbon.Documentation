<script setup lang="ts">
import { FileUp, FolderOpen, History, Sparkles, Trash2 } from '@lucide/vue'
import { onMounted, reactive, ref, useTemplateRef } from 'vue'
import FolderPicker from '../../rust-files/FolderPicker.vue'
import type { RustFiles } from '../../rust-files/use-rust-files'
import { type DraftInfo, draftInfo, dropDraft } from '../model/draft'
import { BIOMES } from '../model/layers'
import type { LandOptions, LandShape } from '../terrain/landscape'
import RangeField from './RangeField.vue'

/** What there is before a map is open. */
defineProps<{ files: RustFiles; busy: { text: string; part: number } | null; problem: string; canGoBack: boolean }>()
const emit = defineEmits<{ create: [options: LandOptions]; open: [file: File | null]; draft: []; back: [] }>()

const options = reactive<LandOptions>({ size: 3000, seed: Math.floor(Math.random() * 100000), shape: 'island', mountains: 0.5, land: 0.6, biome: 'bands' })
const SHAPES: { id: LandShape; name: string; about: string }[] = [
  { id: 'island', name: 'Island', about: 'One big island with hills, mountains and beaches.' },
  { id: 'islands', name: 'Islands', about: 'Several pieces of land with water between them.' },
  { id: 'flat', name: 'Flat', about: 'An even plate of land, to build on from nothing.' },
  { id: 'ocean', name: 'Ocean', about: 'Only water. Raise your own land out of it.' },
]
const draft = ref<DraftInfo | null>(null)
const input = useTemplateRef('input')
const canPick = typeof window !== 'undefined' && 'showOpenFilePicker' in window
onMounted(async () => (draft.value = await draftInfo()))

function take() {
  const file = input.value?.files?.[0]
  if (file) emit('open', file)
  input.value!.value = ''
}

async function forget() {
  await dropDraft()
  draft.value = null
}

const when = (time: number) => new Date(time).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="start">
    <div class="inner">
      <header>
        <h1>Map Editor</h1>
        <p>Make a Rust map, or change one you have. Everything stays on this computer.</p>
        <button v-if="canGoBack" type="button" class="button small quiet" @click="emit('back')">Back to the open map</button>
      </header>
      <div v-if="busy" class="busy" role="status"><div class="bar"><i :style="{ transform: `scaleX(${busy.part || 0.08})` }" /></div><p>{{ busy.text }}</p></div>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <div class="columns" :inert="!!busy">
        <section>
          <h2>New map</h2>
          <div class="shapes" role="group" aria-label="Shape of the land">
            <button v-for="x in SHAPES" :key="x.id" type="button" :aria-pressed="options.shape === x.id" @click="options.shape = x.id"><strong>{{ x.name }}</strong><span>{{ x.about }}</span></button>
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
            <label class="named">Seed <input v-model.number="options.seed" class="field" type="number" min="0" step="1" /></label>
          </div>
          <button type="button" class="button primary" @click="emit('create', { ...options })"><Sparkles :size="17" /> Create map</button>
        </section>
        <div class="side">
          <section>
            <h2>Open a map</h2>
            <p>Any <code>.map</code> file works, from the game’s own generator or a map maker. Parts the editor doesn’t know are kept as they are.</p>
            <button type="button" class="button" @click="canPick ? emit('open', null) : input?.click()"><FileUp :size="17" /> Choose a file</button>
            <input ref="input" type="file" accept=".map" hidden @change="take" />
          </section>
          <section v-if="draft">
            <h2>Go on where you stopped</h2>
            <p><strong>{{ draft.name }}</strong>, {{ draft.size.toLocaleString('en-US') }} m, {{ draft.objects.toLocaleString('en-US') }} objects. Kept in this browser on {{ when(draft.time) }}.</p>
            <div class="row">
              <button type="button" class="button" @click="emit('draft')"><History :size="17" /> Open it</button>
              <button type="button" class="button quiet" @click="forget"><Trash2 :size="16" /> Delete</button>
            </div>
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
  </div>
</template>

<style scoped>
.start {
  font-size: 15px;
  position: absolute;
  inset: 0;
  z-index: 5;
  overflow-y: auto;
  background: var(--bg);
}

.inner {
  max-width: 1080px;
  margin: 0 auto;
  padding: clamp(28px, 6vh, 72px) 28px 40px;
}

h1 {
  font-size: clamp(32px, 4.4vw, 48px);
  font-stretch: 114%;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.025em;
}

header p {
  margin: 10px 0 0;
  color: var(--muted);
  font-size: 17px;
}

header .button {
  margin: 10px 0 0 -12px;
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 24px 56px;
  margin-top: 36px;
}

.columns[inert] {
  opacity: 0.45;
}

section {
  display: grid;
  gap: 14px;
  align-content: start;
}

.side {
  display: grid;
  gap: 32px;
  align-content: start;
}

h2 {
  font-size: 19px;
  font-weight: 640;
}

section p {
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.55;
}

.shapes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.shapes button {
  display: grid;
  gap: 3px;
  align-content: start;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  text-align: left;
}

.shapes button:hover {
  border-color: var(--line-strong);
}

.shapes button[aria-pressed='true'] {
  border-color: var(--ember);
}

.shapes span {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.4;
}

.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

section > .button {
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
  margin-top: 16px;
  color: var(--warn);
}

.busy {
  max-width: 420px;
  margin-top: 24px;
  color: var(--muted);
}

.bar {
  height: 3px;
  margin-bottom: 8px;
  background: var(--line-strong);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

@media (max-width: 820px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
