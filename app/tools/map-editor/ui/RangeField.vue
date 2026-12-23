<script setup lang="ts">
/** A slider with its number next to it, which can be typed as well. */
const props = withDefaults(defineProps<{ label: string; min: number; max: number; step?: number; unit?: string; /** Shown and typed this many times as large, for parts of 1 as percent. */ scale?: number }>(), { step: 1, unit: '', scale: 1 })
const value = defineModel<number>({ required: true })

const shown = () => Math.round(value.value * props.scale * 1000) / 1000

function type(event: Event) {
  const input = event.target as HTMLInputElement
  const number = Number(input.value) / props.scale
  if (input.value !== '' && Number.isFinite(number)) value.value = Math.min(props.max, Math.max(props.min, number))
  input.value = String(shown())
}
</script>

<template>
  <div class="range-field">
    <label><span :title="label">{{ label }}</span><input v-model.number="value" type="range" :min="min" :max="max" :step="step" /></label>
    <span class="number"><input type="number" :aria-label="label" :value="shown()" :min="min * scale" :max="max * scale" :step="step * scale" @change="type" /><i v-if="unit">{{ unit }}</i></span>
  </div>
</template>

<style scoped>
.range-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 58px;
  gap: 8px;
  align-items: center;
}

label {
  display: grid;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  color: var(--muted);
}

label span {
  line-height: 1.2;
}

input[type='range'] {
  width: 100%;
  height: 14px;
  margin: 0;
  accent-color: var(--ember);
}

.number {
  display: flex;
  align-items: baseline;
  height: 22px;
  padding: 1px 5px;
  border: 1px solid var(--line);
  border-radius: 3px;
  background: var(--bg-sunken);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.number:focus-within {
  border-color: var(--ember);
}

.number input {
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  appearance: textfield;
}

.number input::-webkit-inner-spin-button {
  display: none;
}

.number i {
  color: var(--faint);
  font-style: normal;
}
</style>
