<script setup lang="ts">
import type { Vec3 } from '../format/world-file'

/** Three numbers. One that isn't the same for everything selected is empty. */
defineProps<{ label: string; value: [number | null, number | null, number | null]; step?: number }>()
const emit = defineEmits<{ change: [axis: 0 | 1 | 2, value: number] }>()
const AXES = ['X', 'Y', 'Z'] as const

function change(axis: number, event: Event) {
  const input = event.target as HTMLInputElement
  const value = Number(input.value)
  if (input.value !== '' && Number.isFinite(value)) emit('change', axis as 0 | 1 | 2, value)
}

const show = (value: number | null) => (value === null ? '' : String(Math.round(value * 1000) / 1000))
export type { Vec3 }
</script>

<template>
  <fieldset>
    <legend>{{ label }}</legend>
    <label v-for="(axis, i) in AXES" :key="axis" :class="axis.toLowerCase()">
      <span>{{ axis }}</span>
      <input type="number" :aria-label="`${label} ${axis}`" :value="show(value[i])" :step="step ?? 1" :placeholder="value[i] === null ? 'mixed' : ''" @change="change(i, $event)" @keydown.enter="($event.target as HTMLInputElement).blur()" />
    </label>
  </fieldset>
</template>

<style scoped>
fieldset {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  min-width: 0;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 3px;
  color: var(--muted);
}

label {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 5px;
  border: 1px solid var(--line-strong);
  border-radius: 3px;
  background: var(--well);
  font-size: 12px;
}

label:hover {
  border-color: var(--faint);
}

label:focus-within {
  border-color: var(--ember);
}

span {
  font-weight: 650;
}

.x span {
  color: #ef6b62;
}

.y span {
  color: #7fbf7a;
}

.z span {
  color: #7fa9e9;
}

input {
  padding: 0;
  border: 0;
  width: 100%;
  min-width: 0;
  outline: none;
  background: none;
  font-variant-numeric: tabular-nums;
  appearance: textfield;
}

input::-webkit-inner-spin-button {
  display: none;
}
</style>
