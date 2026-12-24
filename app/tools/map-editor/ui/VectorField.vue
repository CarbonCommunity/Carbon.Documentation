<script setup lang="ts">
import type { Vec3 } from '../format/world-file'

/** Three numbers: drag a letter to change one, or type it. One that isn't the same for everything selected is empty. */
const props = defineProps<{ label: string; value: [number | null, number | null, number | null]; step?: number; /** Changing it takes long, so only typed numbers count. */ isSlow?: boolean }>()
const emit = defineEmits<{ change: [axis: 0 | 1 | 2, value: number] }>()
const AXES = ['X', 'Y', 'Z'] as const

type Axis = 0 | 1 | 2
const rounded = (value: number) => Math.round(value * 1000) / 1000

/** Takes sums as well: "+5" and "*2" go from what is there, "10+2.5" stands for itself. */
function read(text: string, now: number | null) {
  const typed = text.trim().replaceAll(',', '.')
  const sum = typed.match(/^(-?[\d.]+)?\s*([+*/]|(?<=\d\s*)-)\s*(-?[\d.]+)$/)
  if (!sum) return typed === '' ? NaN : Number(typed)
  const from = sum[1] === undefined ? now : Number(sum[1])
  if (from === null) return NaN
  const by = Number(sum[3])
  return sum[2] === '+' ? from + by : sum[2] === '-' ? from - by : sum[2] === '*' ? from * by : from / by
}

function change(axis: number, event: Event) {
  const input = event.target as HTMLInputElement
  const now = props.value[axis]
  const value = read(input.value, now)
  if (Number.isFinite(value)) emit('change', axis as Axis, value)
  input.value = show(Number.isFinite(value) ? value : now)
}

/** Shift makes the steps ten times as large, Alt ten times as small. */
const stepOf = (event: { shiftKey: boolean; altKey: boolean }) => (props.step ?? 1) * (event.shiftKey ? 10 : event.altKey ? 0.1 : 1)

function nudge(axis: number, event: KeyboardEvent) {
  const now = props.value[axis]
  if (now === null || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  event.preventDefault()
  const value = rounded(now + stepOf(event) * (event.key === 'ArrowUp' ? 1 : -1))
  ;(event.target as HTMLInputElement).value = show(value)
  emit('change', axis as Axis, value)
}

function drag(axis: number, event: PointerEvent) {
  const now = props.value[axis]
  if (now === null || props.isSlow || event.button !== 0) return
  const letter = event.currentTarget as HTMLElement
  let value = now
  let last = now
  letter.setPointerCapture(event.pointerId)
  letter.onpointermove = (e) => {
    value += e.movementX * stepOf(e) * 0.25
    // In steps, so that numbers stay round.
    const least = stepOf(e) * 0.1
    const next = rounded(Math.round(value / least) * least)
    if (next === last) return
    last = next
    emit('change', axis as Axis, next)
  }
  letter.onpointerup = letter.onpointercancel = () => (letter.onpointermove = null)
}

/** The more there is before the point, the less fits behind it. */
function show(value: number | null) {
  if (value === null) return ''
  const parts = Math.abs(value) < 100 ? 1000 : Math.abs(value) < 1000 ? 100 : 10
  return String(Math.round(value * parts) / parts)
}
export type { Vec3 }
</script>

<template>
  <div class="vector" role="group" :aria-label="label">
    <span class="what">{{ label }}</span>
    <label v-for="(axis, i) in AXES" :key="axis" :class="axis.toLowerCase()">
      <span :class="{ drag: value[i] !== null && !isSlow }" :title="value[i] !== null && !isSlow ? 'Drag to change. Shift takes large steps, Alt small ones' : undefined" @pointerdown="drag(i, $event)" @click.prevent>{{ axis }}</span>
      <input type="text" inputmode="decimal" :aria-label="`${label} ${axis}`" :value="show(value[i])" :placeholder="value[i] === null ? 'mixed' : ''" @change="change(i, $event)" @focus="($event.target as HTMLInputElement).select()" @keydown="nudge(i, $event)" @keydown.enter="($event.target as HTMLInputElement).blur()" />
    </label>
  </div>
</template>

<style scoped>
.vector {
  display: grid;
  grid-template-columns: calc(var(--label, 86px) - 3px) repeat(3, minmax(0, 1fr));
  gap: 3px;
  align-items: center;
}

.what {
  color: var(--muted);
}

label {
  display: flex;
  align-items: center;
  gap: 4px;
  height: var(--control, 24px);
  padding: 0 5px;
  background: var(--well);
}

label:hover {
  background: var(--well-hover);
}

label:focus-within {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

label span {
  font-size: 11px;
  font-weight: 700;
  user-select: none;
}

label .drag {
  margin: 0 -3px 0 -5px;
  padding: 2px 3px 2px 5px;
  cursor: ew-resize;
  touch-action: none;
}

label .drag:hover {
  color: #fff;
}

.x span {
  color: #e8695a;
}

.y span {
  color: #93b84f;
}

.z span {
  color: #6fa3e0;
}

input {
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  font-variant-numeric: tabular-nums;
}
</style>
