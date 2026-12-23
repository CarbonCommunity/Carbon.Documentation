<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'
import RangeField from './RangeField.vue'

/** The size and shape of the brush, and where it may paint. */
defineProps<{ /** What the brush does is either there or not. */ isHard?: boolean }>()
const { brush, limits } = inject(editorKey)!
</script>

<template>
  <div class="fields">
    <RangeField v-model="brush.radius" label="Size" :min="1" :max="400" unit="m" />
    <RangeField v-if="!isHard" v-model="brush.strength" label="Strength" :min="0.01" :max="1" :step="0.01" :scale="100" unit="%" />
    <RangeField v-model="brush.hardness" label="Hard edge" :min="0" :max="0.99" :step="0.01" :scale="100" unit="%" />
    <div class="named"><span>Shape</span><div class="segments" role="group" aria-label="Shape of the brush">
      <button type="button" :aria-pressed="!brush.isSquare" @click="brush.isSquare = false">Round</button>
      <button type="button" :aria-pressed="brush.isSquare" @click="brush.isSquare = true">Square</button>
    </div></div>
    <label class="check" title="Only at some heights and slopes"><input v-model="limits.isOn" type="checkbox" /> Limit where</label>
    <template v-if="limits.isOn">
      <RangeField v-model="limits.minHeight" label="From height" :min="-100" :max="500" unit="m" />
      <RangeField v-model="limits.maxHeight" label="To height" :min="-100" :max="500" unit="m" />
      <RangeField v-model="limits.minSlope" label="From slope" :min="0" :max="90" unit="°" />
      <RangeField v-model="limits.maxSlope" label="To slope" :min="0" :max="90" unit="°" />
    </template>
  </div>
</template>
