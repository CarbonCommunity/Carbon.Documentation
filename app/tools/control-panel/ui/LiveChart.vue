<script setup lang="ts">
import { computed, ref } from 'vue'
import { duration } from '../format'

/** One value over the last minutes. Pointing at it, or the arrow keys, show the value at that time. */
const props = defineProps<{
  label: string
  /** Oldest first. `at` is in milliseconds. */
  points: { at: number; value: number }[]
  format: (value: number) => string
  /** The top of the scale. Higher values raise it. */
  max?: number
  /** What one step of the scale can be a round number of: 1024 for bytes. */
  unit?: number
  /** Only whole numbers on the scale. */
  isWhole?: boolean
}>()

/** The least time the chart is wide, so that the first values don't fill it. */
const MIN_SPAN = 60_000

const end = computed(() => props.points.at(-1)?.at ?? 0)
const span = computed(() => Math.max(MIN_SPAN, end.value - (props.points[0]?.at ?? 0)))

/** A round number at or above the highest value, that splits in two or more steps. */
const scale = computed(() => {
  const highest = Math.max(props.max ?? 0, ...props.points.map((x) => x.value)) || 1
  let unit = 1
  while (props.unit && highest / unit >= props.unit) unit *= props.unit
  const size = 10 ** Math.floor(Math.log10(highest / unit / 2))
  let step = [1, 2, 2.5, 5, 10].map((x) => x * size * unit).find((x) => x * 3 >= highest) ?? highest
  if (props.isWhole) step = Math.ceil(step)
  const count = Math.max(1, Math.ceil(highest / step - 1e-9))
  return { top: step * count, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) }
})

const spots = computed(() => props.points.map((x) => ({ ...x, x: 100 - ((end.value - x.at) / span.value) * 100, y: 100 - (x.value / scale.value.top) * 100 })))
const line = computed(() => spots.value.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(''))
const area = computed(() => (spots.value.length > 1 ? `${line.value}L100 100L${spots.value[0].x.toFixed(2)} 100Z` : ''))

/** The time of the picked value, which stays the same while new ones push it to the left. */
const pickedAt = ref<number | null>(null)
const picked = computed(() => (pickedAt.value === null ? undefined : spots.value.find((x) => x.at === pickedAt.value)))
const shown = computed(() => picked.value ?? spots.value.at(-1))

function point(event: PointerEvent) {
  const box = (event.currentTarget as Element).getBoundingClientRect()
  const x = ((event.clientX - box.left) / box.width) * 100
  let best = spots.value[0]
  for (const spot of spots.value) if (Math.abs(spot.x - x) < Math.abs(best.x - x)) best = spot
  pickedAt.value = best?.at ?? null
}

function onKey(event: KeyboardEvent) {
  const last = spots.value.length - 1
  if (last < 0) return
  const at = picked.value ? spots.value.indexOf(picked.value) : last
  const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[event.key]
  if (next === undefined) return
  event.preventDefault()
  pickedAt.value = spots.value[Math.min(last, Math.max(0, next))].at
}

const time = (at: number) => new Date(at).toLocaleTimeString()
</script>

<template>
  <div class="chart numbers">
    <div class="scale" aria-hidden="true">
      <span v-for="tick in scale.ticks" :key="tick" :style="{ bottom: `${(tick / scale.top) * 100}%` }">{{ format(tick) }}</span>
    </div>
    <div
      class="plot"
      tabindex="0"
      role="slider"
      :aria-label="`${label} over the last ${duration(Math.round(span / 1000))}`"
      aria-valuemin="0"
      :aria-valuemax="scale.top"
      :aria-valuenow="shown?.value ?? 0"
      :aria-valuetext="shown ? `${format(shown.value)} at ${time(shown.at)}` : 'Nothing yet'"
      @pointermove="point"
      @pointerdown="point"
      @pointerleave="pickedAt = null"
      @blur="pickedAt = null"
      @keydown="onKey"
    >
      <i v-for="tick in scale.ticks" :key="tick" class="grid-line" :style="{ bottom: `${(tick / scale.top) * 100}%` }" />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="area" :d="area" />
        <path v-if="spots.length > 1" class="line" :d="line" />
      </svg>
      <i v-if="picked" class="cursor" :style="{ left: `${picked.x}%` }" />
      <i v-if="shown" class="spot" :style="{ left: `${shown.x}%`, top: `${shown.y}%` }" />
      <p v-if="picked" class="tip" :style="{ left: `${picked.x}%`, transform: `translateX(${-picked.x}%)` }">
        <b>{{ format(picked.value) }}</b> {{ time(picked.at) }}
      </p>
    </div>
    <div class="times" aria-hidden="true">
      <span>{{ duration(Math.round(span / 1000)) }} ago</span><span>Now</span>
    </div>
  </div>
</template>

<style scoped>
.chart {
  display: grid;
  grid-template: 150px auto / auto minmax(0, 1fr);
  gap: 6px 10px;
  color: var(--muted);
  font-size: 12.5px;
}

.scale {
  position: relative;
  width: 60px;
}

.scale span {
  position: absolute;
  right: 0;
  line-height: 1;
  white-space: nowrap;
  transform: translateY(50%);
}

.plot {
  position: relative;
  cursor: crosshair;
  touch-action: pan-y;
}

.plot:focus-visible {
  outline-offset: 4px;
}

svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.line {
  fill: none;
  stroke: var(--line-color, var(--ember));
  stroke-width: 2;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.area {
  fill: var(--line-color, var(--ember));
  opacity: 0.1;
}

.grid-line {
  position: absolute;
  inset-inline: 0;
  height: 1px;
  background: var(--line);
}

.cursor {
  position: absolute;
  inset-block: 0;
  width: 1px;
  background: var(--line-strong);
}

.spot {
  position: absolute;
  width: 8px;
  height: 8px;
  margin: -4px;
  border-radius: 50%;
  background: var(--line-color, var(--ember));
  box-shadow: 0 0 0 2px var(--bg);
}

.tip {
  position: absolute;
  bottom: calc(100% + 4px);
  z-index: 1;
  padding: 3px 9px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--raised);
  white-space: nowrap;
  pointer-events: none;
}

.tip b {
  margin-right: 4px;
  color: var(--text);
  font-weight: 620;
}

.times {
  grid-column: 2;
  display: flex;
  justify-content: space-between;
}
</style>
