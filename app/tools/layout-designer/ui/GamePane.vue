<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { active, asBackdrop, cropBottom, cropLeft, cropRight, cropTop, error, layoutOpacity, resetBackdropAlign, starting, startSharing, stopSharing, stream, supported, videoOpacity } from '../state/screenShare'

const video = ref<HTMLVideoElement | null>(null)
const show = () => video.value && (video.value.srcObject = stream.value)
watch(stream, show, { flush: 'post' })
onMounted(show)

const EDGES = [
  { label: 'Top', value: cropTop },
  { label: 'Bottom', value: cropBottom },
  { label: 'Left', value: cropLeft },
  { label: 'Right', value: cropRight },
]
</script>

<template>
  <div class="game">
    <p v-if="!supported">This browser can’t share a window with a page.</p>
    <template v-else>
      <video v-show="active" ref="video" autoplay muted playsinline />
      <template v-if="!active">
        <p>Share your Rust window to place things over the real game. The picture stays on this computer.</p>
        <button type="button" class="button small" :disabled="starting" @click="startSharing">{{ starting ? 'Pick a window…' : 'Share a window' }}</button>
        <p class="hint">Is it black? Set Rust to borderless windowed, or share the whole screen.</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </template>
      <template v-else>
        <button type="button" class="button small" @click="stopSharing">Stop sharing</button>
        <label class="check"><input v-model="asBackdrop" type="checkbox" /> Show it behind the layout</label>
        <template v-if="asBackdrop">
          <label>Layout<input v-model.number="layoutOpacity" type="range" min="0" max="1" step="0.01" aria-label="How visible the layout is" /></label>
          <label>Game<input v-model.number="videoOpacity" type="range" min="0" max="1" step="0.01" aria-label="How visible the game is" /></label>
          <p class="hint">Cut off the title bar and the borders of the window, in percent, until the game fills the canvas.</p>
          <div class="edges">
            <label v-for="edge in EDGES" :key="edge.label">{{ edge.label }}<input v-model.number="edge.value.value" type="number" min="0" max="90" step="0.25" /></label>
          </div>
          <button type="button" class="button small quiet" @click="resetBackdropAlign">Cut off nothing</button>
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.game {
  display: grid;
  justify-items: start;
  gap: 11px;
  padding: 14px;
  color: var(--muted);
  font-size: 14px;
}

video {
  width: 100%;
  background: #000;
}

.hint {
  color: var(--faint);
  font-size: 12.5px;
}

.error {
  color: var(--bad);
}

label {
  display: flex;
  align-items: center;
  gap: 9px;
}

input {
  accent-color: var(--ember-deep);
}

.edges {
  display: grid;
  grid-template-columns: repeat(2, auto);
  gap: 7px 14px;
}

.edges label {
  justify-content: space-between;
}

input[type='number'] {
  width: 66px;
  height: 30px;
  padding: 0 7px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  color: var(--text);
}
</style>
