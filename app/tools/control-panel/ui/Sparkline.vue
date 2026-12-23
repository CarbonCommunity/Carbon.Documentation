<script setup lang="ts">
import { computed } from 'vue'

/** The shape of some values, without numbers. */
const props = defineProps<{ values: number[]; /** The top of the scale. Higher values raise it. */ max?: number }>()

const WIDTH = 100
const HEIGHT = 28

const points = computed(() => {
  const top = Math.max(props.max ?? 0, ...props.values) * 1.1 || 1
  return props.values.map((value, i) => `${((i / Math.max(1, props.values.length - 1)) * WIDTH).toFixed(1)},${(HEIGHT - (value / top) * HEIGHT).toFixed(1)}`)
})
</script>

<template>
  <svg :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" preserveAspectRatio="none" aria-hidden="true">
    <polyline v-if="points.length > 1" :points="points.join(' ')" />
  </svg>
</template>

<style scoped>
svg {
  display: block;
  width: 100%;
  height: 28px;
  overflow: visible;
}

polyline {
  fill: none;
  stroke: var(--line-color, var(--ember));
  stroke-width: 1.5;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
</style>
