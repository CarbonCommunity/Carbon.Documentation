<script setup lang="ts">
import CopyButton from '../../content/CopyButton.vue'

defineProps<{ text: string }>()
</script>

<template>
  <div class="command-line">
    <code>{{ text }}</code>
    <CopyButton :text="text" />
  </div>
</template>

<style scoped>
.command-line {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
  padding: 8px 8px 8px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.command-line code {
  padding: 0;
  background: none;
  font-size: 14px;
  overflow-wrap: anywhere;
}
</style>
