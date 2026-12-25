<script setup lang="ts">
import { Pause, Play, Repeat, RotateCcw, Volume2, VolumeX } from '@lucide/vue'
import { computed } from 'vue'
import { playback, SPEEDS } from './look'

/** Play, pause and the rest, for a clip or an effect. Only a clip has a length to go through. */
const props = defineProps<{ isPlaying: boolean; time: number; length: number | null; hasSound: boolean }>()
defineEmits<{ toggle: []; restart: []; seek: [time: number] }>()

const clock = (seconds: number) => `${seconds.toFixed(2)} s`
const part = computed(() => (props.length ? Math.min(props.time / props.length, 1) * 100 : 0))
</script>

<template>
  <div class="playback" role="group" aria-label="Playback">
    <button type="button" class="play" :aria-label="isPlaying ? 'Pause' : 'Play'" :title="isPlaying ? 'Pause' : 'Play'" @click="$emit('toggle')">
      <Pause v-if="isPlaying" :size="17" fill="currentColor" /><Play v-else :size="17" fill="currentColor" />
    </button>
    <button type="button" class="tool" aria-label="Start again" title="Start again" @click="$emit('restart')"><RotateCcw :size="16" /></button>
    <input
      v-if="length !== null"
      type="range"
      min="0"
      :max="length"
      step="0.001"
      :value="time"
      :style="{ '--part': `${part}%` }"
      aria-label="Time"
      :aria-valuetext="clock(time)"
      @input="$emit('seek', Number(($event.target as HTMLInputElement).value))"
    />
    <span class="time" :class="{ alone: length === null }">{{ clock(time) }}<template v-if="length !== null"> / {{ clock(length) }}</template></span>
    <button type="button" class="tool" aria-label="Loop" :title="playback.isLooping ? 'It starts again by itself' : 'It plays once'" :aria-pressed="playback.isLooping" @click="playback.isLooping = !playback.isLooping"><Repeat :size="16" /></button>
    <button v-if="hasSound" type="button" class="tool" aria-label="Sound" :title="playback.isMuted ? 'Sound is off' : 'Sound is on'" :aria-pressed="!playback.isMuted" @click="playback.isMuted = !playback.isMuted">
      <VolumeX v-if="playback.isMuted" :size="16" /><Volume2 v-else :size="16" />
    </button>
    <select v-model="playback.speed" aria-label="Speed" title="Speed">
      <option v-for="x in SPEEDS" :key="x" :value="x">{{ x }}×</option>
    </select>
  </div>
</template>

<style scoped>
.playback {
  display: flex;
  gap: 6px;
  align-items: center;
  min-height: 52px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
  font-size: 12.5px;
}

.play,
.tool {
  display: grid;
  flex: none;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius);
}

.play {
  background: var(--ember-deep);
  color: #fff;
}

.play:hover {
  background: #dc4029;
}

.tool {
  border-radius: var(--radius);
  color: var(--faint);
}

.tool:hover,
.tool[aria-pressed='true'] {
  color: var(--text);
}

.tool[aria-pressed='true'] {
  background: var(--raised);
}

.time {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time.alone {
  flex: 1;
  padding-left: 4px;
}

input {
  flex: 1;
  min-width: 40px;
  height: 24px;
  margin: 0 4px;
  background: none;
  cursor: pointer;
  appearance: none;
}

input::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: var(--radius);
  background: linear-gradient(to right, var(--ember) var(--part), var(--line-strong) var(--part));
}

input::-moz-range-track {
  height: 4px;
  border-radius: var(--radius);
  background: linear-gradient(to right, var(--ember) var(--part), var(--line-strong) var(--part));
}

input::-webkit-slider-thumb {
  width: 14px;
  height: 14px;
  margin-top: -5px;
  border-radius: var(--radius);
  background: var(--text);
  appearance: none;
}

input::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border: 0;
  border-radius: var(--radius);
  background: var(--text);
}

select {
  flex: none;
  height: 30px;
  padding: 0 4px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--text);
  font: inherit;
}
</style>
