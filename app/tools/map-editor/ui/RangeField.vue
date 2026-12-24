<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'

/** A number between two others on a line: drag anywhere on it to change it, click it to type. */
const props = withDefaults(defineProps<{ label: string; min: number; max: number; step?: number; unit?: string; /** Shown and typed this many times as large, for parts of 1 as percent. */ scale?: number; /** Hours, shown and typed as 17:30. */ isClock?: boolean }>(), { step: 1, unit: '', scale: 1 })
const value = defineModel<number>({ required: true })
const input = useTemplateRef('input')
const bar = useTemplateRef('bar')
const isTyping = ref(false)
const isDragging = ref(false)
let drag: { x: number; value: number } | null = null

const shown = computed(() => {
  if (!props.isClock) return String(Math.round(value.value * props.scale * 1000) / 1000)
  const minutes = Math.round(value.value * 60)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
})
const partOf = (x: number) => Math.min(1, Math.max(0, (x - props.min) / (props.max - props.min)))
/** Numbers that can be below zero fill up from there, to either side. */
const fill = computed(() => {
  const from = props.min < 0 && props.max > 0 ? partOf(0) : 0
  const to = partOf(value.value)
  return { '--from': Math.min(from, to), '--to': Math.max(from, to), '--at': to }
})

function set(next: number) {
  const steps = Math.round((next - props.min) / props.step)
  // Steps such as 0.1 don't add up exactly.
  const exact = Number((props.min + steps * props.step).toFixed(6))
  value.value = Math.min(props.max, Math.max(props.min, exact))
}

function down(event: PointerEvent) {
  if (event.button !== 0 || isTyping.value) return
  bar.value!.setPointerCapture(event.pointerId)
  drag = { x: event.clientX, value: value.value }
}

function move(event: PointerEvent) {
  if (!drag) return
  const moved = event.clientX - drag.x
  if (!isDragging.value && Math.abs(moved) < 3) return
  isDragging.value = true
  const fine = event.shiftKey ? 0.1 : 1
  drag.value += ((moved * (props.max - props.min)) / bar.value!.clientWidth) * fine
  drag.value = Math.min(props.max, Math.max(props.min, drag.value))
  drag.x = event.clientX
  set(drag.value)
}

function up() {
  if (drag && !isDragging.value) type()
  stop()
}

function stop() {
  drag = null
  isDragging.value = false
}

async function type() {
  isTyping.value = true
  await nextTick()
  input.value?.focus()
  input.value?.select()
}

function finish(isKept: boolean) {
  if (!isTyping.value) return
  isTyping.value = false
  const typed = input.value?.value.replace(',', '.') ?? ''
  const [whole, minutes = 0] = (props.isClock ? typed.split(':') : [typed]).map(Number)
  const number = (whole + minutes / 60) / props.scale
  if (isKept && input.value?.value.trim() && Number.isFinite(number)) value.value = Math.min(props.max, Math.max(props.min, number))
}

async function press(event: KeyboardEvent) {
  const jumps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }
  if (event.key in jumps) set(value.value + jumps[event.key] * props.step * (event.shiftKey ? 10 : 1))
  else if (event.key === 'Home') set(props.min)
  else if (event.key === 'End') set(props.max)
  else if (event.key === 'Enter') await type()
  else return
  event.preventDefault()
  event.stopPropagation()
}

async function leave(isKept: boolean) {
  finish(isKept)
  await nextTick()
  bar.value?.focus()
}
</script>

<template>
  <div class="range">
    <span>{{ label }}</span>
    <div v-if="isTyping" class="scrub typing"><input ref="input" type="text" :inputmode="isClock ? 'text' : 'decimal'" :aria-label="label" :value="shown" @blur="finish(true)" @keydown.enter.prevent.stop="leave(true)" @keydown.esc.prevent.stop="leave(false)" /><i v-if="unit">{{ unit }}</i></div>
    <div
      v-else
      ref="bar"
      class="scrub"
      :class="{ dragging: isDragging }"
      :style="fill"
      role="slider"
      tabindex="0"
      :aria-label="label"
      :aria-valuemin="min * scale"
      :aria-valuemax="max * scale"
      :aria-valuenow="value * scale"
      :aria-valuetext="`${shown} ${unit}`"
      title="Drag to change, with Shift for small steps. Click to type."
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="stop"
      @keydown="press"
    >
      <b>{{ shown }}</b><i v-if="unit">{{ unit }}</i>
    </div>
  </div>
</template>

<style scoped>
.range {
  display: grid;
  grid-template-columns: var(--columns, 86px minmax(0, 1fr));
  align-items: center;
  color: var(--muted);
}

.range > span {
  overflow: hidden;
  padding-right: 4px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scrub {
  position: relative;
  display: flex;
  align-items: center;
  height: var(--control, 24px);
  padding: 0 7px;
  overflow: hidden;
  background: var(--well);
  cursor: ew-resize;
  touch-action: pan-y;
  user-select: none;
}

/* Where the number is between the two ends. */
.scrub:not(.typing)::before {
  position: absolute;
  inset: 0 auto 0 calc(var(--from) * 100%);
  width: calc((var(--to) - var(--from)) * 100%);
  background: #34401f;
  box-shadow: inset 0 -2px var(--ember);
  content: '';
}

.scrub:hover,
.scrub.dragging {
  background: var(--well-hover);
}

.scrub:hover::before,
.scrub.dragging::before {
  background: #3f4e25;
}

.scrub:focus-visible,
.typing {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

b,
i {
  position: relative;
}

b {
  color: var(--text);
  font-weight: 640;
  font-variant-numeric: tabular-nums;
}

i {
  margin-left: 3px;
  color: var(--faint);
  font-style: normal;
}

.typing {
  cursor: text;
}

input {
  width: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
</style>
