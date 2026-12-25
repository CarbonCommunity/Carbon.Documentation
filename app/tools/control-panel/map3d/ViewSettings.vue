<script setup lang="ts">
import { Check, Copy } from '@lucide/vue'
import { onScopeDispose, ref } from 'vue'
import { soundSettings } from '../../sound'
import type { FrameStats } from './render/map-scene'
import { asksForCalm, FRAME_GOALS, isQuality, QUALITY, type MapSettings } from './settings'

const props = defineProps<{ settings: MapSettings; stats: FrameStats | null; history: FrameStats[]; hasModels: boolean }>()

const hasCopied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

/** What someone needs to see to find out why the map is slow for somebody else. */
async function copyTimings() {
  const report = { userAgent: navigator.userAgent, settings: props.settings, windows: props.history }
  await navigator.clipboard.writeText(JSON.stringify(report, (_, value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value), 1))
  hasCopied.value = true
  clearTimeout(timer)
  timer = setTimeout(() => (hasCopied.value = false), 2000)
}

onScopeDispose(() => clearTimeout(timer))

const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024).toLocaleString('en')
</script>

<template>
  <section class="settings" aria-label="View">
    <div class="quality">
      <h3 id="map3d-quality">Quality</h3>
      <div class="segments" role="group" aria-labelledby="map3d-quality">
        <button v-for="{ name, values } in QUALITY" :key="name" type="button" :aria-pressed="isQuality(settings, values)" @click="Object.assign(settings, values)">{{ name }}</button>
      </div>
      <p>Lower it if the map stutters.</p>
      <label class="range">
        <span>Keep it smooth</span>
        <select v-model.number="settings.frameGoal" class="field" title="Frames a second to keep up. The 3D picture gets a little less sharp when it would be slower">
          <option v-for="x in FRAME_GOALS" :key="x.value" :value="x.value">{{ x.name }}{{ x.value === 60 || x.value === 120 ? ' fps' : '' }}</option>
        </select>
      </label>
    </div>

    <div class="group">
      <label class="check"><input v-model="settings.labels" type="checkbox" /> Monument names</label>
      <label class="check"><input v-model="settings.grid" type="checkbox" /> Map squares</label>
      <label class="check"><input v-model="settings.contours" type="checkbox" /> Height lines</label>
      <label class="check"><input v-model="settings.zones" type="checkbox" :disabled="!hasModels" /> Volumes and triggers</label>
      <p v-if="!hasModels">Safe zones, radiation and other volumes are in Rust’s files. Open its folder under Monuments to see them.</p>
      <p v-else-if="settings.zones">Green is a safe zone, yellow is radiation, and nobody can build in pink. They show up to 600 m away, but not while you walk.</p>
    </div>

    <div class="group">
      <label class="check"><input v-model="settings.shadows" type="checkbox" /> Shadows</label>
      <label class="check"><input v-model="settings.grass" type="checkbox" /> Grass</label>
      <label class="check"><input v-model="settings.postProcessing" type="checkbox" /> Glow and color grading</label>
      <label class="check"><input v-model="settings.volumetricFog" type="checkbox" /> Light through fog</label>
      <label class="check"><input v-model="settings.temporalSmoothing" type="checkbox" /> Extra smooth edges</label>
      <label class="check"><input v-model="settings.clouds" type="checkbox" /> Volumetric clouds</label>
      <label class="check"><input v-model="settings.environmentVolumes" type="checkbox" /> Dark tunnels and rooms</label>
    </div>

    <div class="group">
      <h3>On foot</h3>
      <label class="range">
        <span>Head movement</span><output>{{ Math.round(settings.headMotion * 100) }}%</output>
        <input v-model.number="settings.headMotion" type="range" min="0" max="2" step="0.05" />
      </label>
      <p v-if="asksForCalm() && !settings.headMotion">Your computer asks for less motion, so this starts at 0%.</p>
      <label class="range">
        <span>Field of view</span><output>{{ settings.walkFov }}°</output>
        <input v-model.number="settings.walkFov" type="range" min="60" max="90" step="1" />
      </label>
      <label class="range">
        <span>Mouse speed</span><output>{{ Math.round(settings.lookSpeed * 100) }}%</output>
        <input v-model.number="settings.lookSpeed" type="range" min="0.1" max="3" step="0.05" />
      </label>
      <label class="check"><input v-model="settings.walkInvert" type="checkbox" /> Invert up and down</label>
      <label class="range">
        <span>Walking speed</span><output>{{ Math.round(settings.walkSpeed * 100) }}%</output>
        <input v-model.number="settings.walkSpeed" type="range" min="0.5" max="3" step="0.05" />
      </label>
      <label class="range">
        <span>Noclip speed</span><output>{{ settings.noclipSpeed }} m/s</output>
        <input v-model.number="settings.noclipSpeed" type="range" min="1" max="100" step="1" />
      </label>
    </div>

    <div class="group">
      <label class="check"><input v-model="soundSettings.isOn" type="checkbox" /> Sounds while you walk</label>
      <label class="range">
        <span>Volume</span><output>{{ Math.round(soundSettings.volume * 100) }}%</output>
        <input v-model.number="soundSettings.volume" type="range" min="0" max="1" step="0.05" :disabled="!soundSettings.isOn" />
      </label>
    </div>

    <div class="group">
      <label class="range">
        <span>Fog</span><output>{{ Math.round(settings.fog * 100) }}%</output>
        <input v-model.number="settings.fog" type="range" min="0" max="2" step="0.05" />
      </label>
      <label class="range">
        <span>Object detail</span><output>{{ Math.round(settings.detail * 100) }}%</output>
        <input v-model.number="settings.detail" type="range" min="0.4" max="2.5" step="0.1" />
      </label>
      <label class="range">
        <span>Objects up to</span><output>{{ (settings.viewDistance / 1000).toFixed(2) }} km</output>
        <input v-model.number="settings.viewDistance" type="range" min="500" max="8000" step="250" />
      </label>
      <label class="range">
        <span>Texture size</span>
        <select v-model.number="settings.textureSize" class="field">
          <option v-for="size in [256, 512, 1024, 2048]" :key="size" :value="size">{{ size }} px</option>
        </select>
      </label>
    </div>

    <div v-if="stats" class="group">
      <h3>Speed</h3>
      <dl>
        <div><dt>Frames per second</dt><dd>{{ stats.fps }}</dd></div>
        <div v-if="stats.scale < 1"><dt>Picture size</dt><dd>{{ Math.round(stats.scale * 100) }}%</dd></div>
        <div><dt>Slowest frame</dt><dd>{{ stats.worstFrame }} ms</dd></div>
        <div><dt>Draw calls</dt><dd>{{ stats.calls.toLocaleString('en') }}</dd></div>
        <div><dt>Triangles</dt><dd>{{ (stats.triangles / 1e6).toFixed(2) }} million</dd></div>
        <div><dt>Models and textures</dt><dd>{{ megabytes(stats.memory.used) }} of {{ megabytes(stats.memory.budget) }} MB</dd></div>
      </dl>
      <p v-if="stats.memory.reach < 1">Memory is short here, so objects appear from closer up.</p>
      <button type="button" class="button small" title="The last 20 seconds, for a bug report" @click="copyTimings">
        <component :is="hasCopied ? Check : Copy" :size="15" /> {{ hasCopied ? 'Copied' : 'Copy frame timings' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.settings {
  overflow-y: auto;
  font-size: 14px;
  scrollbar-width: thin;
}

.quality,
.group {
  display: grid;
  gap: 10px;
  padding: 16px;
}

.group {
  border-top: 1px solid var(--line);
}

h3 {
  font-size: 14.5px;
}

p {
  color: var(--faint);
  font-size: 13px;
}

.segments {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
}

.segments > button {
  padding-inline: 4px;
}

.check {
  display: flex;
  gap: 10px;
  align-items: center;
  cursor: pointer;
}

input {
  accent-color: var(--ember);
}

.check input {
  width: 16px;
  height: 16px;
  margin: 0;
}

.range {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 12px;
  align-items: center;
}

.range input {
  grid-column: 1 / -1;
  width: 100%;
  margin: 0;
}

output,
dd {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

select {
  width: auto;
  min-height: 32px;
  padding: 3px 8px;
  font-size: 13.5px;
}

dl > div {
  display: flex;
  justify-content: space-between;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  color: var(--text);
}

.button {
  justify-self: start;
}
</style>
