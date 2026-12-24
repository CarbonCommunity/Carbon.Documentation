<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Side } from './render/navigation'

/** Which way the view looks. A click on a letter turns it that way, and one in the middle looks straight down. */
const emit = defineEmits<{ look: [from: Side] }>()
/** The camera's turn around the map and how steeply it looks down, both in radians. */
const heading = ref(0)
const pitch = ref(0.6)
defineExpose({
  turn(toHeading: number, toPitch: number) {
    if (Math.abs(toHeading - heading.value) > 0.004) heading.value = toHeading
    if (Math.abs(toPitch - pitch.value) > 0.004) pitch.value = toPitch
  },
})

const POINTS = [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const
const places = computed(() => POINTS.map(([name, angle]) => {
  const at = (angle * Math.PI) / 180 - heading.value
  return { name, x: Math.sin(at) * 25, y: -Math.cos(at) * 25 * Math.max(0.35, Math.sin(pitch.value)) }
}))
</script>

<template>
  <svg class="compass" viewBox="-36 -36 72 72" role="group" aria-label="Which way the view looks">
    <circle r="34" class="disc" />
    <ellipse rx="25" :ry="25 * Math.max(0.35, Math.sin(pitch))" class="ring" />
    <line v-for="p in places" :key="p.name" x1="0" y1="0" :x2="p.x * 0.72" :y2="p.y * 0.72" :class="{ north: p.name === 'N' }" />
    <g role="button" tabindex="0" aria-label="Look straight down" @click="emit('look', 'top')" @keydown.enter="emit('look', 'top')"><title>Look straight down</title><circle r="7" class="middle" /></g>
    <g v-for="p in places" :key="p.name" role="button" tabindex="0" :aria-label="`Look to ${p.name}`" :class="{ north: p.name === 'N' }" :transform="`translate(${p.x} ${p.y})`" @click="emit('look', p.name)" @keydown.enter="emit('look', p.name)">
      <title>{{ { N: 'Look north', E: 'Look east', S: 'Look south', W: 'Look west' }[p.name] }}</title>
      <circle r="7.5" /><text dy="3.6">{{ p.name }}</text>
    </g>
  </svg>
</template>

<style scoped>
.compass {
  position: absolute;
  top: 10px;
  z-index: 1;
  width: 78px;
  height: 78px;
  user-select: none;
}

.disc {
  fill: rgb(20 21 17 / 0.45);
}

.ring {
  fill: none;
  stroke: rgb(255 255 255 / 0.18);
}

line {
  stroke: rgb(255 255 255 / 0.35);
  stroke-width: 1.5;
}

line.north {
  stroke: #e2574c;
}

g {
  cursor: pointer;
  outline: none;
}

g circle {
  fill: #35372f;
  transition: fill 0.1s;
}

g.north circle {
  fill: #b5443a;
}

g:hover circle,
g:focus-visible circle {
  fill: var(--ember-deep);
}

.middle {
  fill: rgb(255 255 255 / 0.22);
}

text {
  fill: #f1efe8;
  font-size: 10px;
  font-weight: 700;
  text-anchor: middle;
}
</style>
