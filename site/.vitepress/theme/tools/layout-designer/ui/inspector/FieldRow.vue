<script setup lang="ts">
/** `plain` is for rows with more than one control. They need labels of their own. */
defineProps<{ label: string; hint?: string; plain?: boolean }>()
</script>

<template>
  <component :is="plain ? 'div' : 'label'" class="row" :role="plain ? 'group' : undefined" :aria-label="plain ? label : undefined">
    <span class="label">{{ label }}</span>
    <div class="controls"><slot /></div>
    <small v-if="hint">{{ hint }}</small>
  </component>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  align-items: center;
  gap: 4px 10px;
  font-size: 13.5px;
}

.label {
  color: var(--muted);
}

.controls {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

small {
  grid-column: 2;
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.45;
}
</style>
