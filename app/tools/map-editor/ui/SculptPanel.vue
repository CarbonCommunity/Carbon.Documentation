<script setup lang="ts">
import { ArrowDownFromLine, ArrowUpFromLine, CloudRain, Dices, Equal, Mountain, MoveUpRight, Ruler, StairsArrowUpRight, TreePalm, Triangle, WavesHorizontal } from '@lucide/vue'
import { computed, inject, ref, watch } from 'vue'
import { editorKey } from '../editor'
import BrushFields from './BrushFields.vue'
import RangeField from './RangeField.vue'
import StampFields from './StampFields.vue'

const { sculpt } = inject(editorKey)!

const MODES = [
  { id: 'raise', name: 'Raise', icon: ArrowUpFromLine, about: 'Hold Ctrl to lower instead.' },
  { id: 'lower', name: 'Lower', icon: ArrowDownFromLine, about: 'Hold Ctrl to raise instead.' },
  { id: 'smooth', name: 'Smooth', icon: WavesHorizontal, about: 'Evens out bumps. Shift does this with every other brush.' },
  { id: 'sharpen', name: 'Sharpen', icon: Triangle, about: 'Makes ridges higher and valleys deeper. Ctrl smooths.' },
  { id: 'flatten', name: 'Flatten', icon: Equal, about: 'Makes everything as high as where you press.' },
  { id: 'height', name: 'Height', icon: Ruler, about: 'Brings the ground to one height above the sea.' },
  { id: 'noise', name: 'Roughen', icon: Dices, about: 'Adds uneven bumps, larger with a larger brush.' },
  { id: 'terrace', name: 'Terraces', icon: StairsArrowUpRight, about: 'Cuts slopes into steps, like layers of rock.' },
  { id: 'shore', name: 'Shore', icon: TreePalm, about: 'Lays a natural beach where land and sea meet. Paint along the coast.' },
  { id: 'rain', name: 'Rain', icon: CloudRain, about: 'Water runs down, digs gullies and leaves earth below. Hold it on a slope.' },
  { id: 'erode', name: 'Slide', icon: Mountain, about: 'Lets ground that is too steep slide down.' },
  { id: 'ramp', name: 'Ramp', icon: MoveUpRight, about: 'Drag from one place to another for an even slope between them.' },
] as const
/** The brush to go back to from the stamps. */
const last = ref<(typeof MODES)[number]['id']>('raise')
watch(() => sculpt.mode, (mode) => mode !== 'stamp' && (last.value = mode), { immediate: true })
const COAST = 'Ground that goes below the sea gets Ocean topology, where the sea can get to it, and ground that comes out loses it. The game has no water without it'
const levels = computed(() => sculpt.mode === 'flatten' || sculpt.mode === 'height')
</script>

<template>
  <div class="panel-body">
    <div class="segments wide" role="group" aria-label="How to shape the land">
      <button type="button" :aria-pressed="sculpt.mode !== 'stamp'" title="Paint with a brush" @click="sculpt.mode = last">Brush</button>
      <button type="button" :aria-pressed="sculpt.mode === 'stamp'" title="Put down a whole mountain, lake or canyon at once" @click="sculpt.mode = 'stamp'">Stamp</button>
    </div>
    <StampFields v-if="sculpt.mode === 'stamp'"><label class="check" title="Objects on it go up and down with the ground"><input v-model="sculpt.movesObjects" type="checkbox" /> Move objects too</label><label class="check" :title="COAST"><input v-model="sculpt.movesCoast" type="checkbox" /> Move the coast too</label></StampFields>
    <template v-else>
      <div class="choices" role="group" aria-label="Brush">
        <button v-for="x in MODES" :key="x.id" type="button" :aria-pressed="sculpt.mode === x.id" :title="x.about" @click="sculpt.mode = x.id"><component :is="x.icon" /> {{ x.name }}</button>
      </div>
      <p class="note">{{ MODES.find((x) => x.id === sculpt.mode)?.about }}</p>
      <RangeField v-if="sculpt.mode === 'height'" v-model="sculpt.height" label="Height" :min="-100" :max="480" :step="0.5" unit="m" title="Alt and click takes the height under the pointer" />
      <RangeField v-if="sculpt.mode === 'terrace'" v-model="sculpt.step" label="Height of a step" :min="1" :max="60" :step="0.5" unit="m" />
      <RangeField v-if="sculpt.mode === 'shore'" v-model="sculpt.beach" label="Width of the beach" :min="5" :max="150" unit="m" />
      <div v-if="levels" class="named"><span>Changes</span><div class="segments" role="group" aria-label="Which ground changes">
        <button type="button" :aria-pressed="sculpt.fill === 'both'" @click="sculpt.fill = 'both'">All</button>
        <button type="button" :aria-pressed="sculpt.fill === 'up'" title="Only fills what is lower" @click="sculpt.fill = 'up'">Lower</button>
        <button type="button" :aria-pressed="sculpt.fill === 'down'" title="Only cuts off what is higher" @click="sculpt.fill = 'down'">Higher</button>
      </div></div>
      <label v-if="sculpt.mode === 'flatten'" class="check" title="Goes on with the slope there is where you press, instead of level"><input v-model="sculpt.followsSlope" type="checkbox" /> Keep the slope</label>
      <BrushFields :is-hard="sculpt.mode === 'ramp'" :is-plain="sculpt.mode === 'ramp'"><label class="check" title="Objects on it go up and down with the ground"><input v-model="sculpt.movesObjects" type="checkbox" /> Move objects too</label><label class="check" :title="COAST"><input v-model="sculpt.movesCoast" type="checkbox" /> Move the coast too</label></BrushFields>
    </template>
  </div>
</template>
