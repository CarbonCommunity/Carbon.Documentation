<script setup lang="ts">
defineProps<{ value: boolean; label: string; hint?: string }>()
defineEmits<{ change: [value: boolean] }>()
</script>

<template>
  <label>
    <input type="checkbox" :checked="value" @change="$emit('change', ($event.target as HTMLInputElement).checked)" />
    <span>{{ label }}<small v-if="hint">{{ hint }}</small></span>
  </label>
</template>

<style scoped>
label {
  display: flex;
  gap: 9px;
  font-size: 13.5px;
  line-height: 1.45;
}

input {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 2px 0 0;
  accent-color: var(--ember-deep);
}

small {
  display: block;
  color: var(--faint);
  font-size: 12.5px;
}
</style>
