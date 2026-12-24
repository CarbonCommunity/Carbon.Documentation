<script setup lang="ts">
import { PaintBucket } from '@lucide/vue'
import { computed, inject, reactive, watch } from 'vue'
import { editorKey } from '../editor'
import { BIOMES, GROUNDS, TOPOLOGIES } from '../model/layers'
import { type PaintLayer, paintAll } from '../terrain/brush'
import { applyRules } from '../terrain/landscape'
import { GRID_NAMES, wholeOf } from '../model/grids'
import BrushFields from './BrushFields.vue'
import RangeField from './RangeField.vue'

const editor = inject(editorKey)!
const { paint, limits } = editor

const LAYERS: { id: PaintLayer; name: string; about: string }[] = [
  { id: 'splat', name: 'Ground', about: 'What the ground is made of. Grass and small plants grow by it.' },
  { id: 'biome', name: 'Biome', about: 'The climate. It colors the ground and decides which trees, animals and weather there are.' },
  { id: 'topology', name: 'Topology', about: 'Tells the game what a place is. What spawns there and where players can build goes by it.' },
  { id: 'alpha', name: 'Holes', about: 'Cuts holes into the ground, for caves and tunnels. Ctrl closes them.' },
  { id: 'water', name: 'Water', about: 'The height of lakes and rivers. It only shows where it is above the ground. Ctrl takes it away.' },
]
const layer = computed(() => LAYERS.find((x) => x.id === paint.layer)!)
const choices = computed(() => (paint.layer === 'splat' ? GROUNDS : paint.layer === 'biome' ? BIOMES : []))
const auto = reactive({ ground: true, topology: true, tiers: false })
const topology = computed(() => TOPOLOGIES.find((x) => 1 << x.index === paint.topology))

// The colors stay the same while painting, so what changes shows at once.
watch(editor.client, async (client) => {
  const rules = (await client?.spawnRules().catch(() => [])) ?? []
  if (editor.client.value === client) editor.spawnRules.value = rules
}, { immediate: true })
const animals = computed(() => [...new Set(editor.spawnRules.value.flatMap((x) => (x.group === 'animals' ? [x.name] : [])))].sort())

function pickTopology(index: number, event: MouseEvent) {
  const bit = 1 << index
  paint.topology = event.ctrlKey || event.shiftKey ? paint.topology ^ bit || bit : bit
}

function fill(isErasing: boolean) {
  const document = editor.document.value!
  const { layer, splat, biome, topology, waterLevel } = paint
  document.edit(isErasing ? 'Clear layer' : 'Fill layer', () => paintAll(document, { layer, value: layer === 'splat' ? splat : layer === 'biome' ? biome : topology, isErasing, level: waterLevel }, limits))
}

/** Works out ground and topologies of all of the map from its shape. */
function runRules() {
  const document = editor.document.value!
  document.edit('Paint by rules', () => {
    const names = GRID_NAMES.filter((x) => (x === 'splat' && auto.ground) || (x === 'topology' && (auto.topology || auto.tiers)))
    for (const x of names) document.touch(x, wholeOf(document.grids[x]))
    applyRules(document.grids, document.size, { ...auto, seed: document.size })
    for (const x of names) document.touched(x, wholeOf(document.grids[x]))
  })
}
</script>

<template>
  <div class="panel-body">
    <div class="segments wide" role="group" aria-label="What to paint">
      <button v-for="x in LAYERS" :key="x.id" type="button" :aria-pressed="paint.layer === x.id" @click="paint.layer = x.id">{{ x.name }}</button>
    </div>
    <p class="note">{{ layer.about }}</p>

    <div v-if="choices.length" class="swatches" role="group" :aria-label="layer.name">
      <button v-for="x in choices" :key="x.index" type="button" :aria-pressed="paint[paint.layer as 'splat' | 'biome'] === x.index" @click="paint[paint.layer as 'splat' | 'biome'] = x.index"><i :style="{ background: x.color }" />{{ x.name }}</button>
    </div>
    <template v-else-if="paint.layer === 'topology'">
      <div class="swatches list" role="group" aria-label="Topology">
        <button v-for="x in TOPOLOGIES" :key="x.index" type="button" :aria-pressed="(paint.topology & (1 << x.index)) !== 0" :title="x.about" @click="pickTopology(x.index, $event)"><i :style="{ background: x.color }" />{{ x.name }}</button>
      </div>
      <p class="note">{{ topology?.about ?? 'Several at once. Ctrl and click adds or takes one away.' }}</p>
    </template>
    <RangeField v-else-if="paint.layer === 'water'" v-model="paint.waterLevel" label="Water height" :min="-10" :max="300" :step="0.1" unit="m" />

    <label v-if="paint.layer !== 'biome'" class="check"><input v-model="paint.isErasing" type="checkbox" /> Take away (Ctrl)</label>
    <BrushFields :is-hard="!['splat', 'biome'].includes(paint.layer)" />
    <label v-if="editor.spawnRules.value.length" class="show" title="By the game’s own rules. How many there are is up to the server.">Show
      <select v-model="paint.spawns" class="field">
        <option value="">What I paint</option>
        <option value="trees">Where trees can spawn</option>
        <option value="ore">Where ore can spawn</option>
        <optgroup label="Where animals can spawn"><option value="animals">All animals</option><option v-for="x in animals" :key="x" :value="x">{{ x }}</option></optgroup>
      </select>
    </label>
    <RangeField v-if="paint.spawns || ['splat', 'biome', 'topology'].includes(paint.layer)" v-model="paint.opacity" :label="paint.spawns ? 'How strong it shows' : 'Show the layer'" :min="0" :max="1" :step="0.05" :scale="100" unit="%" />
    <p class="note">Alt and click picks up what is under the pointer.</p>

    <div class="row">
      <button type="button" class="button small" @click="fill(false)"><PaintBucket :size="15" /> Fill the map</button>
      <button v-if="!['splat', 'biome'].includes(paint.layer)" type="button" class="button small quiet" @click="fill(true)">Clear</button>
    </div>
    <p v-if="limits.isOn" class="note">Only at the heights and slopes set above.</p>

    <section v-if="paint.layer === 'splat' || paint.layer === 'topology'">
      <h3>Paint by rules</h3>
      <p class="note">Works out the whole map from its heights, slopes, coasts and biomes. Roads, monuments and rivers keep what they have.</p>
      <label class="check"><input v-model="auto.ground" type="checkbox" /> Ground</label>
      <label class="check" title="Beaches, forests, cliffs and the like"><input v-model="auto.topology" type="checkbox" /> Topology</label>
      <label class="check" title="From easy in the south to hard in the north"><input v-model="auto.tiers" type="checkbox" /> Tiers</label>
      <button type="button" class="button small" :disabled="!auto.ground && !auto.topology && !auto.tiers" @click="runRules">Paint the map</button>
    </section>
  </div>
</template>

<style scoped>
.show {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}

.show select {
  flex: 1;
  min-width: 0;
}
</style>
