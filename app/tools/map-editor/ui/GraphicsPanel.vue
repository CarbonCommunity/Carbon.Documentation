<script setup lang="ts">
import { computed, inject } from 'vue'
import { asksForCalm, FRAME_GOALS, isQuality, QUALITY } from '../../control-panel/map3d/settings'
import { soundSettings } from '../../sound'
import { editorKey } from '../editor'
import RangeField from './RangeField.vue'

const { graphics, view, stats } = inject(editorKey)!
const SWITCHES = [
  { key: 'shadows', name: 'Shadows' },
  { key: 'grass', name: 'Grass' },
  { key: 'postProcessing', name: 'Glow and color grading' },
  { key: 'temporalSmoothing', name: 'Extra smooth edges' },
  { key: 'clouds', name: 'Volumetric clouds' },
  { key: 'volumetricFog', name: 'Light through fog' },
  { key: 'environmentVolumes', name: 'Dark tunnels and rooms' },
] as const
const kilometres = computed({ get: () => graphics.viewDistance / 1000, set: (value) => (graphics.viewDistance = Math.round(value * 1000)) })
</script>

<template>
  <div class="panel-body">
    <section>
      <h3>Sound</h3>
      <label class="check"><input v-model="soundSettings.isOn" type="checkbox" /> Sounds while you walk</label>
      <RangeField v-model="soundSettings.volume" label="Volume" :min="0" :max="1" :step="0.05" :scale="100" unit="%" />
    </section>
    <section>
      <h3>On foot</h3>
      <RangeField v-model="graphics.headMotion" label="Head movement" title="100% is as much as in Rust" :min="0" :max="2" :step="0.05" :scale="100" unit="%" />
      <p v-if="asksForCalm() && !graphics.headMotion" class="note">Your computer asks for less motion, so this starts at 0%.</p>
      <RangeField v-model="graphics.walkFov" label="Field of view" :min="60" :max="90" unit="°" />
      <RangeField v-model="graphics.lookSpeed" label="Mouse speed" :min="0.1" :max="3" :step="0.05" :scale="100" unit="%" />
    </section>
    <section>
      <h3>Graphics</h3>
      <div class="choices" role="group" aria-label="Quality">
        <button v-for="{ name, values } in QUALITY" :key="name" type="button" :aria-pressed="isQuality(graphics, values)" @click="Object.assign(graphics, values)">{{ name }}</button>
      </div>
      <p class="note">Lower it if the map stutters. The 3D map in the Control Panel uses the same settings for graphics and sound, except for the fog.</p>
    </section>
    <section>
      <h3 id="map-goal">Keep it smooth</h3>
      <div class="choices" role="group" aria-labelledby="map-goal">
        <button v-for="x in FRAME_GOALS" :key="x.value" type="button" :title="x.value === 0 ? 'Always as sharp as it can be' : x.value > 200 ? 'As many frames a second as your screen shows' : `At least ${x.value} frames a second, if the graphics card can`" :aria-pressed="graphics.frameGoal === x.value" @click="graphics.frameGoal = x.value">{{ x.name }}</button>
      </div>
      <p class="note">When your computer can’t keep up, what only shows a few pixels far away goes first, then small things, or the 3D picture gets a little less sharp, for as long as it takes.</p>
    </section>
    <section>
      <label v-for="x in SWITCHES" :key="x.key" class="check"><input v-model="graphics[x.key]" type="checkbox" /> {{ x.name }}</label>
    </section>
    <section>
      <RangeField v-model="view.fog" label="Fog" :min="0" :max="2" :step="0.05" :scale="100" unit="%" />
      <RangeField v-model="graphics.detail" label="Object detail" :min="0.4" :max="2.5" :step="0.1" :scale="100" unit="%" />
      <RangeField v-model="kilometres" label="Objects up to" :min="0.5" :max="8" :step="0.25" unit="km" />
      <label class="named">Texture size
        <select v-model.number="graphics.textureSize" class="field"><option v-for="size in [256, 512, 1024, 2048]" :key="size" :value="size">{{ size }} px</option></select>
      </label>
    </section>
    <p v-if="stats" class="note">{{ stats.fps }} frames per second{{ stats.scale < 1 ? `, picture at ${Math.round(stats.scale * 100)}%` : '' }}{{ stats.least > 0 ? ', less in the background' : '' }}{{ stats.reach < 1 ? `, small things up to ${Math.round(stats.reach * 100)}% as far` : '' }}</p>
  </div>
</template>
