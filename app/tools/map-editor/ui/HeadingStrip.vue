<script setup lang="ts">
import { computed, ref } from 'vue'

/** The strip along the top of the view on foot: which way you look, in degrees, like in the game. */
const heading = ref(0)
defineExpose({
  turn(to: number) {
    if (Math.abs(to - heading.value) > 0.0008) heading.value = to
  },
})

const NAMES: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
/** Pixels between two degrees, and how many degrees it shows to each side. */
const STEP = 5.6
const REACH = 42

const marks = computed(() => {
  const middle = (heading.value * 180) / Math.PI
  const list = []
  for (let at = Math.ceil((middle - REACH) / 5) * 5; at <= middle + REACH; at += 5) {
    const degrees = ((at % 360) + 360) % 360
    const away = Math.abs(at - middle) / REACH
    list.push({ at, x: (at - middle) * STEP, name: NAMES[degrees] ?? (degrees % 10 ? '' : String(degrees)), isPoint: degrees in NAMES, isLong: degrees % 10 === 0, opacity: Math.min(1, (1 - away) * 4) })
  }
  return list
})
</script>

<template>
  <svg class="heading" viewBox="-240 0 480 34" aria-hidden="true">
    <g v-for="m in marks" :key="m.at" :transform="`translate(${m.x} 0)`" :opacity="m.opacity">
      <text v-if="m.name" y="14" :class="{ point: m.isPoint }">{{ m.name }}</text>
      <line :y1="m.isLong ? 20 : 23" y2="26" />
    </g>
    <line class="here" y1="20" y2="32" />
  </svg>
</template>
