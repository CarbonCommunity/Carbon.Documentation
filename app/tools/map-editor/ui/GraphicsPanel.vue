<script setup lang="ts">
import { computed, inject } from 'vue'
import { isQuality, QUALITY } from '../../control-panel/map3d/settings'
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
    <h3>Graphics</h3>
    <div class="choices" role="group" aria-label="Quality">
      <button v-for="{ name, values } in QUALITY" :key="name" type="button" :aria-pressed="isQuality(graphics, values)" @click="Object.assign(graphics, values)">{{ name }}</button>
    </div>
    <p class="note">Lower it if the map stutters. The 3D map in the Control Panel uses the same settings for graphics and sound, except for the fog.</p>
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
    <p v-if="stats" class="note">{{ stats.fps }} frames per second</p>
  </div>
</template>
