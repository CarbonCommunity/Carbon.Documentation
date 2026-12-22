<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Sample } from '../session'

/** One value over the last minutes. Moving over it shows the value at that time. */
const props = defineProps<{
  label: string
  samples: Sample[]
  of: (sample: Sample) => number
  format: (value: number) => string
  /** The top of the scale. Without one it follows the highest value. */
  max?: number
  color?: string
}>()

const WIDTH = 300
const HEIGHT = 56

const points = computed(() => {
  const first = props.samples[0]?.at ?? 0
  const span = Math.max(1, (props.samples.at(-1)?.at ?? 0) - first)
  const values = props.samples.map(props.of)
  const top = Math.max(props.max ?? 0, ...values) * 1.05 || 1
  return props.samples.map((sample, i) => ({ at: sample.at, value: values[i], x: ((sample.at - first) / span) * WIDTH, y: HEIGHT - (values[i] / top) * HEIGHT }))
})
const line = computed(() => points.value.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''))

const hovered = ref<number | null>(null)
const shown = computed(() => (hovered.value === null ? points.value.at(-1) : points.value[hovered.value]))
const when = computed(() => (hovered.value === null || !shown.value ? '' : new Date(shown.value.at).toLocaleTimeString()))

function hover(event: PointerEvent) {
  const box = (event.currentTarget as Element).getBoundingClientRect()
  const x = ((event.clientX - box.left) / box.width) * WIDTH
  let best = 0
  points.value.forEach((point, i) => {
    if (Math.abs(point.x - x) < Math.abs(points.value[best].x - x)) best = i
  })
  hovered.value = points.value.length ? best : null
}
</script>

<template>
  <figure :style="{ '--line-color': color }">
    <figcaption>
      {{ label }}<small>{{ when }}</small>
      <strong>{{ shown ? format(shown.value) : '…' }}</strong>
    </figcaption>
    <svg :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" preserveAspectRatio="none" aria-hidden="true" @pointermove="hover" @pointerleave="hovered = null">
      <line class="base" x1="0" :x2="WIDTH" :y1="HEIGHT" :y2="HEIGHT" />
      <path v-if="points.length > 1" :d="line" />
      <line v-if="hovered !== null && shown" class="cursor" :x1="shown.x" :x2="shown.x" y1="0" :y2="HEIGHT" />
    </svg>
  </figure>
</template>

<style scoped>
figcaption {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--muted);
  font-size: 13.5px;
}

small {
  flex: 1;
  color: var(--faint);
  font-size: 12.5px;
  text-align: right;
}

strong {
  white-space: nowrap;
  color: var(--text);
  font-size: 17px;
  font-weight: 620;
  font-variant-numeric: tabular-nums;
}

svg {
  width: 100%;
  height: 56px;
  margin-top: 6px;
  overflow: visible;
}

path,
line {
  fill: none;
  stroke: var(--line-color, var(--ember));
  stroke-width: 2;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.base,
.cursor {
  stroke: var(--line-strong);
  stroke-width: 1;
}
</style>
