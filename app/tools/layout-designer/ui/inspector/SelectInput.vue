<script setup lang="ts" generic="T extends string">
defineProps<{ value: T; options: { value: T; label: string }[]; label?: string }>()
defineEmits<{ change: [value: T] }>()
</script>

<template>
  <select :value="value" :aria-label="label" @change="$emit('change', ($event.target as HTMLSelectElement).value as T)">
    <option v-for="x in options" :key="x.value" :value="x.value">{{ x.label }}</option>
  </select>
</template>

<style scoped>
select {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 5px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

select:hover {
  border-color: var(--line-strong);
}
</style>
