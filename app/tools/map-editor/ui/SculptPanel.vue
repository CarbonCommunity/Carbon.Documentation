<script setup lang="ts">
import { ArrowDownFromLine, ArrowUpFromLine, Dices, Equal, MoveUpRight, Mountain, Ruler, Waves } from '@lucide/vue'
import { inject } from 'vue'
import { editorKey } from '../editor'
import BrushFields from './BrushFields.vue'
import RangeField from './RangeField.vue'

const { sculpt } = inject(editorKey)!

const MODES = [
  { id: 'raise', name: 'Raise', icon: ArrowUpFromLine, about: 'Hold Ctrl to lower instead.' },
  { id: 'lower', name: 'Lower', icon: ArrowDownFromLine, about: 'Hold Ctrl to raise instead.' },
  { id: 'smooth', name: 'Smooth', icon: Waves, about: 'Evens out bumps. Shift does this with every other brush.' },
  { id: 'flatten', name: 'Flatten', icon: Equal, about: 'Makes everything as high as where you press.' },
  { id: 'height', name: 'Set height', icon: Ruler, about: 'Brings the ground to one height above the sea.' },
  { id: 'noise', name: 'Roughen', icon: Dices, about: 'Adds uneven bumps, larger with a larger brush.' },
  { id: 'erode', name: 'Erode', icon: Mountain, about: 'Lets ground that is too steep slide down.' },
  { id: 'ramp', name: 'Ramp', icon: MoveUpRight, about: 'Drag from one place to another for an even slope between them.' },
] as const
</script>

<template>
  <div class="panel-body">
    <div class="choices" role="group" aria-label="Brush">
      <button v-for="x in MODES" :key="x.id" type="button" :aria-pressed="sculpt.mode === x.id" @click="sculpt.mode = x.id"><component :is="x.icon" :size="17" /> {{ x.name }}</button>
    </div>
    <p class="note">{{ MODES.find((x) => x.id === sculpt.mode)?.about }}</p>
    <RangeField v-if="sculpt.mode === 'height'" v-model="sculpt.height" label="Height" :min="-100" :max="480" :step="0.5" unit="m" />
    <BrushFields />
    <label class="check" title="Objects on it go up and down with the ground"><input v-model="sculpt.movesObjects" type="checkbox" /> Move objects too</label>
  </div>
</template>
