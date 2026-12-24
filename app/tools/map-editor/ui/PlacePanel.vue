<script setup lang="ts">
import { Plus, X } from '@lucide/vue'
import { computed, inject, watch } from 'vue'
import { editorKey, type MixItem } from '../editor'
import { BIOMES, GROUNDS } from '../model/layers'
import { readableName } from '../model/prefabs'
import BrushFields from './BrushFields.vue'
import RangeField from './RangeField.vue'

const editor = inject(editorKey)!
const { place, seat, snap } = editor
const name = computed(() => place.custom?.name ?? (place.path ? readableName(place.path) : ''))
/** Its land only fits it upright and at its own size. */
const isShaping = computed(() => place.shapes && !place.isScatter && !!seat.value?.stamp)
watch(() => place.minScale, (value) => (place.maxScale = Math.max(place.maxScale, value)))
watch(() => place.maxScale, (value) => (place.minScale = Math.min(place.minScale, value)))

/** What was picked for single clicks is the first thing to scatter. */
function scatter() {
  if (!place.mix.length && (place.path || place.custom)) place.mix.push({ path: place.path, custom: place.custom, category: place.category, weight: 5 })
  place.isScatter = true
}

const nameOf = (x: MixItem) => x.custom?.name ?? readableName(x.path)
const total = computed(() => place.mix.reduce((sum, x) => sum + x.weight, 0))
const weigh = (i: number, weight: number) => place.mix.splice(i, 1, { ...place.mix[i], weight })
const flip = (key: 'grounds' | 'biomes', index: number) => (place[key] ^= 1 << index)
</script>

<template>
  <div class="panel-body">
    <h3 v-if="name && !place.isScatter">{{ name }}</h3>
    <p v-else-if="!place.isScatter" class="note">Drag something from the Prefabs window onto the map. Or click it there first, and then on the map as often as you like.</p>
    <div class="segments wide" role="group" aria-label="How to place it">
      <button type="button" :aria-pressed="!place.isScatter" @click="place.isScatter = false">One per click</button>
      <button type="button" :aria-pressed="place.isScatter" @click="scatter">Scatter</button>
    </div>
    <template v-if="place.isScatter">
      <p v-if="!place.mix.length" class="note">Click prefabs in the Prefabs window to scatter them together.</p>
      <ul v-else class="mix">
        <li v-for="(x, i) in place.mix" :key="x.custom?.id ?? x.path" :title="x.path">
          <RangeField :model-value="x.weight" :label="nameOf(x)" :min="1" :max="10" @update:model-value="weigh(i, $event)" />
          <small>{{ Math.round((x.weight / total) * 100) }} %</small>
          <button type="button" class="tiny" :aria-label="`Leave out ${nameOf(x)}`" title="Leave it out" @click="place.mix.splice(i, 1)"><X :size="12" /></button>
        </li>
      </ul>
      <button type="button" class="button small" title="Find another prefab to scatter (Shift P)" @click="editor.quick.value = { use: 'mix', at: null }"><Plus :size="13" /> Add a prefab</button>
      <BrushFields is-hard />
      <RangeField v-model="place.density" label="How fast" :min="0.01" :max="1" :step="0.01" :scale="100" unit="%" />
      <RangeField v-model="place.spacing" label="Least distance" :min="0.5" :max="80" :step="0.5" unit="m" />
      <label class="check" title="Large things keep a larger distance"><input v-model="place.spacesBySize" type="checkbox" /> Room by size</label>
      <div class="named only"><span>Only on</span><div class="chips" role="group" aria-label="Grounds to scatter on">
        <button v-for="x in GROUNDS" :key="x.name" type="button" :aria-pressed="!!(place.grounds & (1 << x.index))" @click="flip('grounds', x.index)"><i :style="{ background: x.color }" />{{ x.name }}</button>
      </div></div>
      <div class="named only"><span>Only in</span><div class="chips" role="group" aria-label="Biomes to scatter in">
        <button v-for="x in BIOMES" :key="x.name" type="button" :aria-pressed="!!(place.biomes & (1 << x.index))" @click="flip('biomes', x.index)"><i :style="{ background: x.color }" />{{ x.name }}</button>
      </div></div>
      <label class="check" title="Hold Ctrl and drag to erase. Without this, only the prefabs above go"><input v-model="place.erasesAll" type="checkbox" /> Ctrl erases all</label>
    </template>
    <label v-else class="check" title="Sides meet the sides of what is next to it, so walls and foundations fit together"><input v-model="snap.toObjects" type="checkbox" /> Snap to objects (J)</label>
    <label class="check"><input v-model="place.randomTurn" type="checkbox" /> Turn at random</label>
    <label v-if="seat?.stamp && !place.isScatter" class="check" title="Heights, ground, topology and holes that come with it, like when the game makes a map"><input v-model="place.shapes" type="checkbox" /> Shape the land to it</label>
    <label v-if="!isShaping" class="check"><input v-model="place.leans" type="checkbox" /> Lean with slope</label>
    <RangeField v-model="place.turn" label="Turn (R)" :min="0" :max="360" :step="5" unit="°" />
    <RangeField v-model="place.offset" label="Above ground" :min="-10" :max="10" :step="0.1" unit="m" />
    <RangeField v-if="!isShaping" v-model="place.minScale" label="Smallest" :min="0.1" :max="5" :step="0.05" unit="×" />
    <RangeField v-if="!isShaping" v-model="place.maxScale" label="Largest" :min="0.1" :max="5" :step="0.05" unit="×" />
  </div>
</template>

<style scoped>
.mix {
  display: grid;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.mix li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 34px 18px;
  gap: 3px;
  align-items: center;
}

.mix small {
  color: var(--faint);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.only {
  align-items: start !important;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

.chips button {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 19px;
  padding: 0 6px;
  background: var(--well);
  color: var(--muted);
  font-size: 11.5px;
}

.chips button:hover {
  color: var(--text);
}

.chips button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.chips i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
</style>
