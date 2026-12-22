<script setup lang="ts">
const props = defineProps<{ value: number; label?: string; min?: number; max?: number; step?: number }>()
const emit = defineEmits<{ change: [value: number] }>()

function onChange(e: Event) {
  const input = e.target as HTMLInputElement
  const value = input.valueAsNumber
  if (Number.isNaN(value)) input.value = String(props.value)
  else {
    const allowed = Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, value))
    input.value = String(allowed)
    emit('change', allowed)
  }
}
</script>

<template>
  <input type="number" :value="value" :aria-label="label" :title="label" :min="min" :max="max" :step="step ?? 1" @change="onChange" />
</template>

<style scoped>
input {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 7px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font-variant-numeric: tabular-nums;
}

input:hover {
  border-color: var(--line-strong);
}

input:focus {
  outline: none;
  border-color: var(--ember);
}
</style>
