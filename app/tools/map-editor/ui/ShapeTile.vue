<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import type { LandPicture } from '../terrain/land-picture'
import { drawTiny } from './tiny-land'

/** A small model of one shape of land, that turns under the pointer. */
const props = defineProps<{ picture: LandPicture | null; size: number; name: string; about: string; isPicked: boolean; isCalm: boolean }>()
const emit = defineEmits<{ pick: [] }>()
const canvas = useTemplateRef('canvas')
/** Where it stands when nobody touches it. */
const REST = 0.45
const WIDE = 132
const HIGH = 108
let turn = REST
let time = 0
let isOver = false
let frame = 0
let last = 0

const paint = () => props.picture && canvas.value && drawTiny(canvas.value, props.picture, props.size, turn, time)

function step(now: number) {
  const seconds = Math.min(0.05, (now - last) / 1000)
  last = now
  time += seconds
  if (isOver) turn += seconds * 0.9
  else {
    // Back the short way.
    const left = ((((REST - turn) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI
    turn += left * Math.min(1, seconds * 7)
    if (Math.abs(left) < 0.01) {
      turn = REST
      frame = 0
      return void paint()
    }
  }
  paint()
  frame = requestAnimationFrame(step)
}

function hover(isOn: boolean) {
  isOver = isOn && !props.isCalm
  if (!isOver || frame) return
  last = performance.now()
  frame = requestAnimationFrame(step)
}

onMounted(paint)
watch(() => props.picture, () => !frame && paint())
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <button type="button" :class="{ calm: isCalm }" :title="about" :aria-pressed="isPicked" @click="emit('pick')" @pointerenter="hover(true)" @pointerleave="hover(false)" @focus="hover(true)" @blur="hover(false)">
    <canvas ref="canvas" :width="WIDE" :height="HIGH" aria-hidden="true" />
    {{ name }}
  </button>
</template>

<style scoped>
button {
  display: grid;
  gap: 1px;
  justify-items: center;
  padding: 4px 2px 5px;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.3;
  transition: background 0.15s, border-color 0.15s;
}

canvas {
  display: block;
  width: 100%;
  aspect-ratio: 132 / 108;
  transition: transform 0.35s var(--ease);
}

button:hover {
  background: rgb(255 255 255 / 0.05);
  color: var(--text);
}

button:hover canvas {
  transform: scale(1.07) translateY(-2px);
}

button[aria-pressed='true'] {
  border-color: var(--ember);
  background: var(--ember-tint);
  color: var(--text);
  font-weight: 600;
}

.calm canvas {
  transition: none;
}
</style>
