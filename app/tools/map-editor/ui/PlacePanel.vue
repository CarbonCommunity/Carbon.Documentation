<script setup lang="ts">
import { computed, inject, watch } from 'vue'
import { editorKey } from '../editor'
import { readableName } from '../model/prefabs'
import BrushFields from './BrushFields.vue'
import RangeField from './RangeField.vue'

const { place } = inject(editorKey)!
const name = computed(() => place.custom?.name ?? (place.path ? readableName(place.path) : ''))
watch(() => place.minScale, (value) => (place.maxScale = Math.max(place.maxScale, value)))
watch(() => place.maxScale, (value) => (place.minScale = Math.min(place.minScale, value)))
</script>

<template>
  <div class="panel-body">
    <h3 v-if="name">{{ name }}</h3>
    <p v-else class="note">Drag something from the Prefabs window onto the map. Or click it there first, and then on the map as often as you like.</p>
    <div class="segments wide" role="group" aria-label="How to place it">
      <button type="button" :aria-pressed="!place.isScatter" @click="place.isScatter = false">One per click</button>
      <button type="button" :aria-pressed="place.isScatter" @click="place.isScatter = true">Scatter</button>
    </div>
    <label class="check"><input v-model="place.randomTurn" type="checkbox" /> Turn it at random</label>
    <label class="check"><input v-model="place.leans" type="checkbox" /> Lean with the slope</label>
    <RangeField v-model="place.turn" label="Turn (R)" :min="0" :max="360" :step="5" unit="°" />
    <RangeField v-model="place.offset" label="Above the ground" :min="-10" :max="10" :step="0.1" unit="m" />
    <RangeField v-model="place.minScale" label="Smallest" :min="0.1" :max="5" :step="0.05" unit="×" />
    <RangeField v-model="place.maxScale" label="Largest" :min="0.1" :max="5" :step="0.05" unit="×" />
    <template v-if="place.isScatter">
      <RangeField v-model="place.spacing" label="Least distance" :min="0.5" :max="80" :step="0.5" unit="m" />
      <RangeField v-model="place.density" label="How many" :min="0.01" :max="1" :step="0.01" :scale="100" unit="%" />
      <BrushFields is-hard />
    </template>
    <p v-else class="note">Click on the map. Esc stops.</p>
  </div>
</template>
