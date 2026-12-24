<script setup lang="ts">
import { inject } from 'vue'
import { editorKey } from '../editor'
import { type Falloff, weightAt } from '../terrain/brush'
import RangeField from './RangeField.vue'

/** The size and shape of the brush, and where it may work. */
defineProps<{ /** What the brush does is either there or not. */ isHard?: boolean; /** It goes all the way to its edge. */ isFull?: boolean; /** Where it works is set elsewhere. */ hasOwnLimits?: boolean; /** Only its size and how it fades count. */ isPlain?: boolean }>()
defineSlots<{ /** Switches that go with where it works. */ first?(): unknown; default?(): unknown }>()
const { brush, limits } = inject(editorKey)!

const FALLOFFS: { id: Falloff; name: string }[] = [
  { id: 'smooth', name: 'Smooth, without any edges' },
  { id: 'dome', name: 'Dome, full almost to the edge' },
  { id: 'cone', name: 'Cone, down in a straight line' },
  { id: 'tip', name: 'Tip, mostly in the middle' },
]
const POINTS = Array.from({ length: 33 }, (_, i) => i / 16 - 1)
/** The brush seen from the side. */
const profile = (falloff: Falloff) => `M0 13${POINTS.map((x) => `L${((x + 1) * 15).toFixed(1)} ${(12.5 - weightAt({ ...brush, falloff, isSquare: false }, x, 0) * 11).toFixed(1)}`).join('')}L30 13Z`

const PLACES: { name: string; about: string; at: [minHeight: number, maxHeight: number, minSlope: number, maxSlope: number] }[] = [
  { name: 'Flat', about: 'Up to 15°', at: [-100, 500, 0, 15] },
  { name: 'Slopes', about: 'Between 15° and 38°', at: [-100, 500, 15, 38] },
  { name: 'Cliffs', about: 'Steeper than 38°', at: [-100, 500, 38, 90] },
  { name: 'Shore', about: 'From 3 m below the sea to 5 m above it', at: [-3, 5, 0, 90] },
  { name: 'Dry land', about: 'Everything above the sea', at: [0, 500, 0, 90] },
]
const isAt = ([minHeight, maxHeight, minSlope, maxSlope]: (typeof PLACES)[number]['at']) => limits.minHeight === minHeight && limits.maxHeight === maxHeight && limits.minSlope === minSlope && limits.maxSlope === maxSlope
const limitTo = ([minHeight, maxHeight, minSlope, maxSlope]: (typeof PLACES)[number]['at']) => Object.assign(limits, { minHeight, maxHeight, minSlope, maxSlope })
</script>

<template>
  <section>
    <RangeField v-model="brush.radius" label="Size" :min="1" :max="400" unit="m" title="Shift and the wheel, [ and ], or hold S and move sideways" />
    <RangeField v-if="!isHard" v-model="brush.strength" label="Strength" :min="0.01" :max="1" :step="0.01" :scale="100" unit="%" title="Ctrl and the wheel, or hold S and move up and down" />
    <template v-if="!isFull">
      <div class="named"><span>Falloff</span><div class="segments" role="group" aria-label="How the brush fades to its edge">
        <button v-for="x in FALLOFFS" :key="x.id" type="button" :aria-pressed="brush.falloff === x.id" :aria-label="x.name" :title="x.name" @click="brush.falloff = x.id"><svg viewBox="0 0 30 14" aria-hidden="true"><path :d="profile(x.id)" /></svg></button>
      </div></div>
      <RangeField v-model="brush.hardness" label="Full inside" :min="0" :max="0.95" :step="0.01" :scale="100" unit="%" title="How much of the brush is at full strength, before it fades" />
    </template>
    <RangeField v-if="!isPlain" v-model="brush.roughness" label="Ragged edge" :min="0" :max="1" :step="0.01" :scale="100" unit="%" title="Patches eat into the edge, so it looks grown and not drawn" />
    <div v-if="!isPlain" class="named"><span>Shape</span><div class="segments" role="group" aria-label="Shape of the brush">
      <button type="button" :aria-pressed="!brush.isSquare" @click="brush.isSquare = false">Round</button>
      <button type="button" :aria-pressed="brush.isSquare" @click="brush.isSquare = true">Square</button>
    </div></div>
    <RangeField v-if="!isPlain" v-model="brush.steadiness" label="Steady hand" :min="0" :max="1" :step="0.05" :scale="100" unit="%" title="The brush trails behind the pointer, which makes long, even lines" />
    <div v-if="brush.hasPen && !isPlain" class="named" title="What pressing the pen harder does"><span>Pen pressure</span><div class="segments" role="group" aria-label="What pressing the pen harder does">
      <button type="button" :aria-pressed="brush.pressure === 'strength'" @click="brush.pressure = 'strength'">Strength</button>
      <button type="button" :aria-pressed="brush.pressure === 'size'" @click="brush.pressure = 'size'">Size</button>
      <button type="button" :aria-pressed="brush.pressure === 'off'" @click="brush.pressure = 'off'">Off</button>
    </div></div>
  </section>
  <section>
    <slot name="first" />
    <template v-if="!hasOwnLimits && !isPlain">
      <label class="check" title="Only at some heights and slopes"><input v-model="limits.isOn" type="checkbox" /> Limit where</label>
      <template v-if="limits.isOn">
        <div class="segments places" role="group" aria-label="Where the brush works"><button v-for="x in PLACES" :key="x.name" type="button" :aria-pressed="isAt(x.at)" :title="x.about" @click="limitTo(x.at)">{{ x.name }}</button></div>
        <RangeField v-model="limits.minHeight" label="From height" :min="-100" :max="500" unit="m" />
        <RangeField v-model="limits.maxHeight" label="To height" :min="-100" :max="500" unit="m" />
        <RangeField v-model="limits.minSlope" label="From slope" :min="0" :max="90" unit="°" />
        <RangeField v-model="limits.maxSlope" label="To slope" :min="0" :max="90" unit="°" />
        <RangeField v-model="limits.fade" label="Soft ends" :min="0" :max="1" :step="0.05" :scale="100" unit="%" title="It fades out past these heights and slopes, up to 20 m and 15°" />
        <label class="check" title="Darkens the ground the brush leaves alone"><input v-model="limits.isShown" type="checkbox" /> Show on the map</label>
      </template>
    </template>
    <slot />
  </section>
</template>

<style scoped>
.segments svg {
  display: block;
  width: 30px;
  height: 14px;
  margin: 0 auto;
  fill: currentColor;
}

.places {
  margin-top: 4px;
}

.segments.places button {
  padding: 0 2px;
}
</style>
