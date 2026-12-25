<script setup lang="ts">
import { computed, type Component } from 'vue'
import { number } from '../format'

/** One thing that goes up and down, like health. Drag the bar or type a number; it only counts once it's saved. */
const props = defineProps<{
  label: string
  icon: Component
  color: string
  /** What the server says it is, marked on the bar while it's being changed. */
  now: number
  /** Which end is the good one. */
  best: 'full' | 'empty'
  canEdit: boolean
}>()
const value = defineModel<number>({ required: true })
const max = defineModel<number>('max', { required: true })

/** A cleared field holds an empty text. */
const top = computed(() => Number(max.value) || 0)
const partOf = (x: number) => (top.value ? Math.min(1, Math.max(0, Number(x) / top.value)) : 0)
const goal = computed(() => (props.best === 'full' ? top.value : 0))

function slide(event: Event) {
  const next = (event.target as HTMLInputElement).valueAsNumber
  value.value = top.value > 20 ? Math.round(next) : Math.round(next * 100) / 100
}

/** There can't be more than the most. */
function lower() {
  if (typeof max.value === 'number' && value.value > max.value) value.value = max.value
}
</script>

<template>
  <div class="vital" role="group" :aria-label="label" :style="{ '--color': color }">
    <p>
      <component :is="icon" :size="15" /><span class="label">{{ label }}</span>
      <template v-if="canEdit">
        <button v-if="value !== goal" type="button" class="quick" :aria-label="`${best === 'full' ? 'Fill' : 'Clear'} ${label.toLowerCase()}`" @click="value = goal">{{ best === 'full' ? 'Fill' : 'Clear' }}</button>
        <input v-model.number="value" class="numbers" type="number" step="any" min="0" :max="max" required :aria-label="label" />
        <span class="of">/</span>
        <input v-model.number="max" class="numbers most" type="number" step="any" min="0" required :aria-label="`Most ${label.toLowerCase()} there can be`" title="The most there can be" @change="lower" />
      </template>
      <span v-else class="numbers">{{ number(value) }} / {{ number(max) }}</span>
    </p>
    <div class="track" :class="{ editable: canEdit }">
      <i class="fill" :style="{ transform: `scaleX(${partOf(value)})` }" />
      <i v-if="value !== now" class="was" :style="{ left: `${partOf(now) * 100}%` }" />
      <i v-if="canEdit" class="grip" :style="{ left: `${partOf(value) * 100}%` }" />
      <input v-if="canEdit" type="range" min="0" :max="top" step="any" :value="value" :aria-label="`Drag ${label.toLowerCase()}`" :aria-valuetext="`${value} of ${max}`" @input="slide" />
    </div>
  </div>
</template>

<style scoped>
p {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  font-size: 13.5px;
}

svg {
  flex: none;
  margin-right: 4px;
  color: var(--color);
}

.label {
  flex: 1;
  font-weight: 540;
}

p input {
  width: 62px;
  min-height: 26px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font: inherit;
  text-align: right;
  appearance: textfield;
}

p input::-webkit-inner-spin-button {
  display: none;
}

p input:hover {
  border-color: var(--line-strong);
}

.most,
.of {
  color: var(--muted);
}

.quick {
  min-height: 26px;
  padding: 0 8px;
  margin-right: 4px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13px;
}

.quick:hover {
  background: var(--raised);
  color: var(--text);
}

.track {
  position: relative;
  height: 8px;
  margin: 3px 0;
  border-radius: var(--radius);
  background: var(--raised);
}

.fill {
  position: absolute;
  inset: 0;
  border-radius: var(--radius);
  background: var(--color);
  transform-origin: left;
}

.was,
.grip {
  position: absolute;
  pointer-events: none;
}

.was {
  top: -3px;
  bottom: -3px;
  width: 2px;
  margin-left: -1px;
  background: var(--text);
  opacity: 0.6;
}

.grip {
  top: 50%;
  width: 14px;
  height: 14px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--text);
  transform: translate(-50%, -50%);
  transition: scale 0.12s;
}

/* Reaches past the bar, so it's easy to grab. */
.track input {
  position: absolute;
  inset: -9px -7px;
  width: calc(100% + 14px);
  height: 26px;
  margin: 0;
  opacity: 0;
  cursor: ew-resize;
}

.track:hover .grip {
  scale: 1.2;
}

.track:has(input:focus-visible) {
  outline: 2px solid var(--ember);
  outline-offset: 4px;
}
</style>
