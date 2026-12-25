<script setup lang="ts">
import { LoaderCircle, Play, Square } from '@lucide/vue'
import { computed, inject, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { playerKey } from './player'

/** A sound as a picture of how loud it is. A click plays it from there. */
const props = defineProps<{ path: string }>()
const emit = defineEmits<{ facts: [facts: [string, string][]] }>()

const player = inject(playerKey)!
const canvas = useTemplateRef('canvas')
const length = ref(0)
const problem = ref('')
/** The loudest moment in each piece, 0 to 1. */
let peaks: number[] = []
let observer: ResizeObserver | undefined
let isGone = false

const BAR = 3
const PIECES = 240

const isCurrent = computed(() => player.state.path === props.path)
const part = computed(() => (isCurrent.value && length.value ? player.state.time / length.value : 0))
const clock = (seconds: number) => (seconds < 10 ? `${seconds.toFixed(2)} s` : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`)

function draw() {
  const element = canvas.value
  if (!element || !element.clientWidth) return
  const scale = Math.min(devicePixelRatio, 2)
  const { clientWidth: width, clientHeight: height } = element
  element.width = width * scale
  element.height = height * scale
  const context = element.getContext('2d')!
  const style = getComputedStyle(element)
  context.scale(scale, scale)
  const count = Math.floor(width / (BAR + 1))
  for (let i = 0; i < count; i++) {
    const loud = peaks[Math.floor((i / count) * peaks.length)] ?? 0
    const size = Math.max(2, loud * height)
    context.fillStyle = style.getPropertyValue((i + 0.5) / count <= part.value ? '--ember' : '--line-strong')
    context.fillRect(i * (BAR + 1), (height - size) / 2, BAR, size)
  }
}

async function load() {
  try {
    const sound = await player.load(props.path)
    if (isGone) return
    length.value = sound.length
    emit('facts', [
      ['Length', clock(sound.length)],
      ['Channels', sound.channels === 1 ? 'Mono' : sound.channels === 2 ? 'Stereo' : String(sound.channels)],
      ['Sample rate', `${(sound.frequency / 1000).toLocaleString('en-US')} kHz`],
    ])
    // Decoding takes its bytes away, and the player still needs them.
    const samples = (await new OfflineAudioContext(1, 1, 44100).decodeAudioData(sound.bytes.slice().buffer as ArrayBuffer)).getChannelData(0)
    if (isGone) return
    const size = Math.max(1, Math.floor(samples.length / PIECES))
    peaks = Array.from({ length: PIECES }, (_, i) => {
      let most = 0
      for (let s = i * size; s < Math.min(samples.length, (i + 1) * size); s++) most = Math.max(most, Math.abs(samples[s]))
      return most
    })
    // Quiet sounds would be a flat line.
    const loudest = Math.max(0.01, ...peaks)
    peaks = peaks.map((x) => x / loudest)
    draw()
  } catch (ex) {
    if (!isGone) problem.value = ex instanceof Error ? ex.message : String(ex)
  }
}

function playFrom(event: MouseEvent) {
  const { left, width } = canvas.value!.getBoundingClientRect()
  void player.play(props.path, ((event.clientX - left) / width) * length.value)
}

onMounted(() => {
  observer = new ResizeObserver(draw)
  observer.observe(canvas.value!)
  void load()
})
watch(part, draw)
onBeforeUnmount(() => {
  isGone = true
  observer?.disconnect()
})
</script>

<template>
  <div class="stage">
    <canvas ref="canvas" aria-hidden="true" @click="playFrom" />
    <p v-if="problem" role="alert">{{ problem }}</p>
    <div v-else class="controls">
      <button type="button" class="play" :aria-label="isCurrent ? 'Stop' : 'Play'" @click="player.toggle(path)">
        <LoaderCircle v-if="isCurrent && player.state.isLoading" :size="20" class="turning" />
        <Square v-else-if="isCurrent && player.state.isPlaying" :size="16" fill="currentColor" />
        <Play v-else :size="19" fill="currentColor" />
      </button>
      <span v-if="length">{{ clock(isCurrent ? player.state.time : 0) }} / {{ clock(length) }}</span>
    </div>
  </div>
</template>

<style scoped>
.stage {
  display: grid;
  gap: 18px;
  padding: 56px 20px 18px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
}

canvas {
  width: 100%;
  height: 110px;
  cursor: pointer;
}

.controls {
  display: flex;
  gap: 14px;
  align-items: center;
  color: var(--muted);
  font-size: 13.5px;
  font-variant-numeric: tabular-nums;
}

.play {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius);
  background: var(--ember-deep);
  color: #fff;
}

.play:hover {
  background: #dc4029;
}

p {
  color: var(--warn);
  font-size: 13.5px;
}

.turning {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}
</style>
