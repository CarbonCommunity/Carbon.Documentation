<script setup lang="ts">
import { Footprints, Plane, RotateCcw } from '@lucide/vue'
import { computed, inject, ref } from 'vue'
import { FLY_SPEEDS, FLYING } from '../../control-panel/map3d/render/fly-motion'
import { asksForCalm, walkingDefaults } from '../../control-panel/map3d/settings'
import { editorKey } from '../editor'
import RangeField from './RangeField.vue'

/** How the camera moves and sees, in the air and on foot, each with its own settings. */
const props = defineProps<{ isWalking?: boolean; title?: string }>()
const { graphics } = inject(editorKey)!
const isOnFoot = ref(!!props.isWalking)
const defaults = computed(() => (isOnFoot.value ? walkingDefaults() : FLYING))
const isChanged = computed(() => Object.entries(defaults.value).some(([key, value]) => graphics[key as keyof typeof graphics] !== value))
</script>

<template>
  <section>
    <h3 v-if="title">{{ title }}</h3>
    <div class="choices ways" role="group" aria-label="Which camera">
      <button type="button" :aria-pressed="!isOnFoot" @click="isOnFoot = false"><Plane /> Flying</button>
      <button type="button" :aria-pressed="isOnFoot" @click="isOnFoot = true"><Footprints /> Walking</button>
    </div>
  </section>
  <template v-if="!isOnFoot">
    <section>
      <h3>Speed</h3>
      <RangeField v-model="graphics.flySpeed" label="Speed" title="The wheel changes it too, while you hold the right button" :min="FLY_SPEEDS.min" :max="FLY_SPEEDS.max" unit="m/s" />
      <RangeField v-model="graphics.flyBoost" label="With Shift" title="This many times as fast" :min="1" :max="20" :step="0.5" unit="× as fast" />
      <RangeField v-model="graphics.flyEase" label="Ease" title="How long it takes to get to its speed and to stop. At 0 it does both at once" :min="0" :max="1.5" :step="0.05" unit="s" />
    </section>
    <section>
      <h3>The longer you fly</h3>
      <RangeField v-model="graphics.flyGrowth" label="Speeds up" title="How much faster it gets each second, until you let go of the keys" :min="0" :max="2" :step="0.05" :scale="100" unit="% a second" />
      <RangeField v-if="graphics.flyGrowth" v-model="graphics.flyGrowthMost" label="At most" title="It gets no faster than this many times your speed" :min="2" :max="50" unit="× as fast" />
    </section>
    <section>
      <h3>Mouse</h3>
      <RangeField v-model="graphics.flyLook" label="Mouse speed" :min="0.1" :max="3" :step="0.05" :scale="100" unit="%" />
      <RangeField v-model="graphics.zoomSpeed" label="Zoom speed" :min="0.1" :max="3" :step="0.05" :scale="100" unit="%" />
      <label class="check"><input v-model="graphics.flyInvert" type="checkbox" /> Invert up and down</label>
    </section>
    <section>
      <h3>View</h3>
      <RangeField v-model="graphics.flyFov" label="Field of view" :min="30" :max="100" unit="°" />
    </section>
  </template>
  <template v-else>
    <section>
      <h3>Speed</h3>
      <RangeField v-model="graphics.walkSpeed" label="Walk and run" title="100% is as fast as in Rust" :min="0.5" :max="3" :step="0.05" :scale="100" unit="%" />
      <RangeField v-model="graphics.noclipSpeed" label="Noclip" title="Flying through anything with O. Shift is 5 times as fast" :min="1" :max="100" unit="m/s" />
    </section>
    <section>
      <h3>Mouse</h3>
      <RangeField v-model="graphics.lookSpeed" label="Mouse speed" :min="0.1" :max="3" :step="0.05" :scale="100" unit="%" />
      <label class="check"><input v-model="graphics.walkInvert" type="checkbox" /> Invert up and down</label>
    </section>
    <section>
      <h3>View</h3>
      <RangeField v-model="graphics.walkFov" label="Field of view" :min="60" :max="90" unit="°" />
      <RangeField v-model="graphics.headMotion" label="Head movement" title="100% is as much as in Rust" :min="0" :max="2" :step="0.05" :scale="100" unit="%" />
      <p v-if="asksForCalm() && !graphics.headMotion" class="note">Your computer asks for less motion, so this starts at 0%.</p>
    </section>
  </template>
  <button type="button" class="button small reset" :disabled="!isChanged" @click="Object.assign(graphics, defaults)"><RotateCcw :size="13" /> {{ isOnFoot ? 'Reset walking' : 'Reset flying' }}</button>
</template>

<style scoped>
.map-editor .panel-body.panel-body .choices.ways {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.reset {
  margin-top: 8px;
}
</style>
