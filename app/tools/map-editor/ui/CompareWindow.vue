<script setup lang="ts">
import { FileUp, FolderInput, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef } from 'vue'
import { prefabId } from '../../server/protocol'
import { type Comparison, compareMaps, isSame, type Pair } from '../compare/compare'
import { drawDifference, drawLand } from '../compare/draw'
import { readFile } from '../format/files'
import type { WorldFile } from '../format/world-file'
import { emptyPlan } from '../generate/plan'
import type { TestBranch } from '../model/desktop'
import { readableName } from '../model/prefabs'
import { canUseRust, makeWithRust, type RustReport } from '../model/rust-maker'

/** Two maps next to each other: the same seed from two versions of Rust, or two files. */
const props = defineProps<{ pathOf: (id: number) => string | undefined }>()
const emit = defineEmits<{ close: []; open: [map: Blob, name: string] }>()

const BRANCHES: { id: TestBranch; name: string }[] = [{ id: 'public', name: 'Public' }, { id: 'release', name: 'Release' }, { id: 'staging', name: 'Staging' }]
const hasRust = canUseRust()

interface Side {
  from: TestBranch | 'file'
  file: File | null
}
interface Made {
  name: string
  map: Blob
  world: WorldFile
  report: RustReport | null
}

const window = useTemplateRef('window')
const inputs = useTemplateRef('inputs')
const pictures = useTemplateRef('pictures')
const difference = useTemplateRef('difference')
const sides = reactive<[Side, Side]>(hasRust ? [{ from: 'public', file: null }, { from: 'staging', file: null }] : [{ from: 'file', file: null }, { from: 'file', file: null }])
const size = ref(3000)
const seed = ref(Math.floor(Math.random() * 1_000_000))
const work = ref<{ text: string; part: number | null } | null>(null)
const problem = ref('')
const made = shallowRef<[Made, Made] | null>(null)
const found = shallowRef<Comparison | null>(null)
let stop: AbortController | null = null

const isMade = computed(() => sides.some((x) => x.from !== 'file'))
const isReady = computed(() => sides.every((x) => x.from !== 'file' || x.file) && Number.isInteger(size.value) && size.value >= 1000 && size.value <= 6000 && Number.isInteger(seed.value) && seed.value >= 0 && seed.value <= 2147483647)

onMounted(() => window.value?.showModal())
onBeforeUnmount(() => stop?.abort())

function pickFile(i: number, event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.[0]) sides[i] = { from: 'file', file: input.files[0] }
  input.value = ''
}

async function take({ from, file }: Side, signal: AbortSignal): Promise<Made> {
  let map: Blob
  let report: RustReport | null = null
  const name = from === 'file' ? file!.name : BRANCHES.find((x) => x.id === from)!.name
  if (from === 'file') map = file!
  else {
    try {
      ;({ map, report } = await makeWithRust({ branch: from, size: size.value, seed: seed.value, plan: emptyPlan(), customs: [] }, ({ text, part }) => (work.value = { text: `${name}: ${text}`, part }), signal))
    } catch (ex) {
      // That one of them can't make the map is what somebody may be looking for.
      throw signal.aborted ? ex : new Error(`${name}: ${(ex as Error).message}`)
    }
  }
  work.value = { text: `${name}: Reading the map`, part: null }
  const { keeper, ...world } = await readFile(map)
  keeper.dispose()
  return { name, map, world, report }
}

async function compare() {
  stop = new AbortController()
  const { signal } = stop
  problem.value = ''
  found.value = made.value = null
  try {
    const first = await take(sides[0], signal)
    const second = await take(sides[1], signal)
    signal.throwIfAborted()
    work.value = { text: 'Comparing', part: null }
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 30))
    found.value = compareMaps(first.world, second.world, [first.report, second.report])
    made.value = [first, second]
    work.value = null
    await nextTick()
    drawLand(pictures.value![0], found.value.a)
    drawLand(pictures.value![1], found.value.b)
    drawDifference(difference.value!, found.value)
  } catch (ex) {
    if (!signal.aborted) problem.value = (ex as Error).message
  }
  work.value = null
}

// ---------- In words ----------

const known = computed(() => new Map(made.value?.flatMap(({ report }) => [...Object.keys(report?.prefabs ?? {}), ...(report?.rules.flatMap((x) => Object.values(x.folders ?? {}).flat()) ?? [])].map((x): [number, string] => [prefabId(x), x]))))
const nameOf = (id: number) => {
  const path = props.pathOf(id) ?? known.value.get(id)
  return path ? readableName(path) : `Prefab ${id}`
}
const whole = (x: number) => Math.round(x).toLocaleString('en-US')
const percent = (x: number) => `${x.toFixed(x < 10 ? 2 : 1)}%`
const at = (x: [number, number]) => x.map(Math.round).join(', ')
const signed = (a: number, b: number) => `${b > a ? '+' : '−'}${whole(Math.abs(b - a))}`
const shifted = (x: Pair) => Math.abs(x.a - x.b) >= 0.05
const sums = computed(() => {
  const x = found.value
  if (!x) return []
  const moved = x.monuments.filter((m) => m.from && m.to).length
  const gone = x.monuments.filter((m) => !m.to).length
  const added = x.monuments.filter((m) => !m.from).length
  return [
    { name: 'Land', text: x.landChanged ? `${percent(x.landChanged * 100)} has another height, by up to ${whole(x.landMost)} m` : 'The same' },
    { name: 'Monuments', text: x.monuments.length ? [`${x.same} the same`, moved && `${moved} moved`, gone && `${gone} missing`, added && `${added} new`].filter(Boolean).join(', ') : 'The same' },
    ...x.counts.map((c) => ({ name: c.name, text: c.a === c.b ? `${whole(c.a)} in both` : `${whole(c.a)} and ${whole(c.b)}` })),
    ...(x.rules ? [{ name: 'Rules', text: x.rules.length ? `${x.rules.length} different` : 'The same' }] : []),
  ]
})
const shares = computed(() => found.value?.shares.map((x) => ({ ...x, pairs: x.pairs.filter(shifted) })).filter((x) => x.pairs.length) ?? [])
const paths = computed(() => found.value?.paths.filter((x) => x.a !== x.b || Math.abs(x.longA - x.longB) >= 1) ?? [])
const MOST = 200
</script>

<template>
  <dialog ref="window" class="compare" aria-labelledby="compare-title" @close="emit('close')" @click.self="!work && window?.close()">
    <header><h2 id="compare-title">Compare two maps</h2><button type="button" class="icon" title="Close (Esc)" aria-label="Close" @click="window?.close()"><X :size="14" /></button></header>
    <form @submit.prevent="compare">
      <fieldset v-for="(side, i) in sides" :key="i" :disabled="!!work">
        <legend>{{ i ? 'With' : 'Compare' }}</legend>
        <select v-if="hasRust" v-model="side.from" :aria-label="i ? 'With' : 'Compare'"><option v-for="x in BRANCHES" :key="x.id" :value="x.id">{{ x.name }} branch</option><option value="file">A map file</option></select>
        <button v-if="side.from === 'file'" type="button" @click="inputs![i].click()"><FileUp :size="13" /><span>{{ side.file?.name ?? 'Choose a map' }}</span></button>
        <input ref="inputs" type="file" accept=".map" hidden @change="pickFile(i, $event)" />
      </fieldset>
      <template v-if="isMade">
        <label>Size<input v-model.number="size" type="number" min="1000" max="6000" step="1" :disabled="!!work" /></label>
        <label>Seed<input v-model.number="seed" type="number" min="0" max="2147483647" :disabled="!!work" /></label>
      </template>
      <button v-if="work" type="button" @click="stop?.abort()">Stop</button>
      <button v-else type="submit" class="main" :disabled="!isReady">Compare</button>
    </form>
    <p v-if="problem" class="warn" role="alert">{{ problem }}</p>
    <div v-if="work" class="work" role="status"><p>{{ work.text }}<template v-if="work.part !== null">, {{ Math.floor(work.part * 100) }}%</template></p><div class="track"><i :style="{ transform: `scaleX(${work.part ?? 0})` }" /></div></div>
    <p v-else-if="!found && !problem" class="start">{{ hasRust ? 'Each branch makes the same seed with its own generator, on this computer. A branch you haven’t used yet first downloads its server: about 3 GB, 9 GB on the disk.' : 'Pick two maps of the same size. In the Windows app, Rust’s own branches can make them for you.' }}</p>

    <div v-if="found && made" class="found">
      <p v-if="isSame(found)" class="same">The two maps are the same.</p>
      <div class="pictures">
        <figure v-for="(x, i) in made" :key="i"><canvas ref="pictures" /><figcaption>{{ x.name }}<button type="button" title="Open this map in the editor" @click="emit('open', x.map, `${x.name} ${isMade ? `${size} ${seed}` : ''}`.replace(/\.map/, '').trim())"><FolderInput :size="13" /> Open</button></figcaption></figure>
        <figure><canvas ref="difference" /><figcaption>Different<span class="key"><i class="land" />land <i class="old" />monument before <i class="new" />after</span></figcaption></figure>
      </div>
      <dl><div v-for="x in sums" :key="x.name"><dt>{{ x.name }}</dt><dd>{{ x.text }}</dd></div></dl>

      <details v-if="found.monuments.length" open>
        <summary>Monuments <span>{{ found.monuments.length }}</span></summary>
        <table><thead><tr><th scope="col">Monument</th><th scope="col">{{ made[0].name }}</th><th scope="col">{{ made[1].name }}</th><th scope="col">Moved</th></tr></thead>
          <tbody><tr v-for="(x, i) in found.monuments" :key="i"><th scope="row">{{ nameOf(x.id) }}</th><td>{{ x.from ? at(x.from) : 'Missing' }}</td><td>{{ x.to ? at(x.to) : 'Missing' }}</td><td>{{ x.from && x.to ? `${whole(x.far)} m` : '' }}</td></tr></tbody></table>
      </details>
      <details v-if="found.rules?.length" open>
        <summary>Rules of the generator <span>{{ found.rules.length }}</span></summary>
        <table><thead><tr><th scope="col">Rule</th><th scope="col">Setting</th><th scope="col">{{ made[0].name }}</th><th scope="col">{{ made[1].name }}</th></tr></thead>
          <tbody><tr v-for="(x, i) in found.rules.slice(0, MOST)" :key="i"><th scope="row">{{ x.rule }}</th><td>{{ x.what }}</td><td>{{ x.a }}</td><td>{{ x.b }}</td></tr></tbody></table>
      </details>
      <details v-if="found.objects.length">
        <summary>Objects <span>{{ found.objects.length }}</span></summary>
        <table><thead><tr><th scope="col">Prefab</th><th scope="col">{{ made[0].name }}</th><th scope="col">{{ made[1].name }}</th><th scope="col">Difference</th></tr></thead>
          <tbody><tr v-for="x in found.objects.slice(0, MOST)" :key="x.id"><th scope="row">{{ nameOf(x.id) }}</th><td>{{ whole(x.a) }}</td><td>{{ whole(x.b) }}</td><td>{{ signed(x.a, x.b) }}</td></tr></tbody></table>
        <p v-if="found.objects.length > MOST">And {{ found.objects.length - MOST }} more with smaller differences.</p>
      </details>
      <details v-if="paths.length">
        <summary>Roads, rivers, rails and power lines <span>{{ paths.length }}</span></summary>
        <table><thead><tr><th scope="col">Kind</th><th scope="col">{{ made[0].name }}</th><th scope="col">{{ made[1].name }}</th></tr></thead>
          <tbody><tr v-for="x in paths" :key="x.name"><th scope="row">{{ x.name }}</th><td>{{ x.a }}, {{ whole(x.longA) }} m</td><td>{{ x.b }}, {{ whole(x.longB) }} m</td></tr></tbody></table>
      </details>
      <details v-for="s in shares" :key="s.name">
        <summary>{{ s.name }} <span>{{ s.pairs.length }}</span></summary>
        <table><thead><tr><th scope="col">Part of the map</th><th scope="col">{{ made[0].name }}</th><th scope="col">{{ made[1].name }}</th></tr></thead>
          <tbody><tr v-for="x in s.pairs" :key="x.name"><th scope="row">{{ x.name }}</th><td>{{ percent(x.a) }}</td><td>{{ percent(x.b) }}</td></tr></tbody></table>
      </details>
      <details v-if="found.times">
        <summary>How long the generator took</summary>
        <table><thead><tr><th scope="col">Step</th><th scope="col">{{ made[0].name }}</th><th scope="col">{{ made[1].name }}</th></tr></thead>
          <tbody><tr v-for="x in found.times" :key="x.name"><th scope="row">{{ x.name }}</th><td>{{ x.a.toFixed(1) }} s</td><td>{{ x.b.toFixed(1) }} s</td></tr></tbody></table>
      </details>
    </div>
  </dialog>
</template>

<style scoped>
.compare {
  width: min(960px, calc(100vw - 24px));
  max-height: calc(100dvh - 48px);
  margin: auto;
  padding: 0 0 12px;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.compare::backdrop {
  background: rgb(0 0 0 / 0.45);
}

header {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 7px 5px 12px;
  background: var(--surface);
}

h2 {
  font-size: 14px;
  font-weight: 640;
}

form {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 10px;
  padding: 2px 12px 11px;
  border-bottom: 1px solid var(--line);
}

fieldset {
  display: flex;
  gap: 3px;
  margin: 0;
  padding: 0;
  border: 0;
}

legend,
form label {
  padding: 0;
  color: var(--faint);
  font-size: 12px;
}

form label {
  display: grid;
}

form :is(select, button, input) {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  border: 0;
  border-radius: 0;
  background: var(--well);
  color: var(--text);
  font-size: 13px;
}

form input[hidden] {
  display: none;
}

form input {
  width: 104px;
}

form button {
  background: var(--raised);
}

form button span {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

form > button {
  margin-left: auto;
  padding: 0 14px;
  font-weight: 560;
}

form .main {
  background: var(--ember-deep);
  color: #fff;
}

form :disabled {
  opacity: 0.5;
}

.warn,
.start,
.work,
.same {
  margin: 0;
  padding: 12px 12px 0;
  color: var(--muted);
}

.start {
  max-width: 70ch;
}

.warn {
  color: #f0b27a;
}

.same {
  padding: 0 0 10px;
  color: var(--listed);
}

.work p {
  margin: 0 0 6px;
}

.track {
  height: 3px;
  background: var(--well);
}

.track i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
}

.found {
  padding: 12px 12px 0;
}

.pictures {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

figure {
  margin: 0;
}

canvas {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  background: var(--well);
}

figcaption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 0;
}

figcaption button {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--listed);
}

.key {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--faint);
  font-size: 11.5px;
}

.key i {
  width: 8px;
  height: 8px;
}

.land {
  background: rgb(235 120 40);
}

.old {
  background: #ff5d4d;
}

.new {
  background: #9be15d;
}

dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px 16px;
  margin: 8px 0;
}

dt {
  color: var(--faint);
  font-size: 12px;
}

dd {
  margin: 0;
}

details {
  border-top: 1px solid var(--line);
}

summary {
  padding: 7px 0;
  font-weight: 560;
  cursor: pointer;
}

summary span {
  color: var(--faint);
  font-weight: 400;
}

table {
  width: 100%;
  margin-bottom: 8px;
  border-collapse: collapse;
  table-layout: fixed;
}

table th,
td {
  padding: 2px 10px 2px 0;
  font-weight: 400;
  text-align: left;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

thead th {
  color: var(--faint);
  font-size: 12px;
}

tbody tr:hover {
  background: var(--hover);
}

@media (max-width: 620px) {
  .pictures {
    grid-template-columns: 1fr;
  }
}
</style>
