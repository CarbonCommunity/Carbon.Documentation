<script setup lang="ts">
import { computed } from 'vue'

/** Which way something looks, seen from above with north up. Drag it around; Shift steps by 15 degrees. */
const props = defineProps<{ now: number }>()
const value = defineModel<number>({ required: true })

const POINTS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest']
const angle = computed(() => (((Number(value.value) || 0) % 360) + 360) % 360)
const facing = computed(() => POINTS[Math.round(angle.value / 45) % 8])

function turnTo(event: PointerEvent) {
  const dial = event.currentTarget as HTMLElement
  if (!dial.hasPointerCapture(event.pointerId)) return
  const { left, top, width, height } = dial.getBoundingClientRect()
  const degrees = (Math.atan2(event.clientX - left - width / 2, top + height / 2 - event.clientY) * 180) / Math.PI
  const step = event.shiftKey ? 15 : 1
  value.value = (Math.round(degrees / step) * step + 360) % 360
}
function grab(event: PointerEvent) {
  const dial = event.currentTarget as HTMLElement
  if (dial.closest('fieldset')?.disabled) return
  dial.setPointerCapture(event.pointerId)
  turnTo(event)
}
const turn = (by: number) => (value.value = (Math.round((angle.value + by) * 100) / 100 + 360) % 360)
</script>

<template>
  <div class="compass">
    <div
      class="dial"
      role="slider"
      tabindex="0"
      aria-label="Direction it looks in"
      aria-valuemin="0"
      aria-valuemax="360"
      :aria-valuenow="angle"
      :aria-valuetext="`${angle} degrees, ${facing}`"
      @pointerdown="grab"
      @pointermove="turnTo"
      @keydown.left.prevent="turn(-5)"
      @keydown.down.prevent="turn(-5)"
      @keydown.right.prevent="turn(5)"
      @keydown.up.prevent="turn(5)"
    >
      <svg viewBox="-50 -50 100 100" aria-hidden="true">
        <circle r="46" class="ring" />
        <line v-for="i in 24" :key="i" y1="-46" :y2="i % 6 === 0 ? -38 : -42" :transform="`rotate(${i * 15})`" class="tick" />
        <text y="-26">N</text>
        <line v-if="props.now !== value" y2="-40" class="was" :transform="`rotate(${props.now})`" />
        <path d="M0 -21 L9 13 L0 7 L-9 13 Z" class="needle" :transform="`rotate(${angle})`" />
      </svg>
    </div>
    <div>
      <b class="numbers">{{ Math.round(angle) }}°</b>
      <span>{{ facing }}</span>
      <div class="turns">
        <button type="button" aria-label="Turn 45 degrees left" @click="turn(-45)">−45°</button>
        <button type="button" aria-label="Turn 45 degrees right" @click="turn(45)">+45°</button>
        <button type="button" aria-label="Turn around" @click="turn(180)">180°</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.compass {
  display: flex;
  align-items: center;
  gap: 14px;
}

.dial {
  flex: none;
  width: 92px;
  height: 92px;
  border-radius: 50%;
  cursor: grab;
  touch-action: none;
}

.dial:active {
  cursor: grabbing;
}

.ring {
  fill: var(--bg-sunken);
  stroke: var(--line-strong);
}

.dial:hover .ring {
  stroke: var(--faint);
}

.tick {
  stroke: var(--faint);
  stroke-width: 1.2;
}

text {
  fill: var(--muted);
  font-size: 11px;
  font-weight: 600;
  text-anchor: middle;
}

.needle {
  fill: var(--ember);
}

.was {
  stroke: var(--text);
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
  opacity: 0.6;
}

b {
  margin-right: 8px;
  font-size: 17px;
}

span {
  color: var(--muted);
  font-size: 13.5px;
}

.turns {
  display: flex;
  gap: 5px;
  margin-top: 8px;
}

.turns button {
  min-height: 28px;
  padding: 0 9px;
  border-radius: var(--radius);
  background: var(--raised);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.turns button:hover {
  color: var(--ember-hover);
}
</style>
