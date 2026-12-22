<script setup lang="ts">
import CopyButton from '../../content/CopyButton.vue'
import Signature from './Signature.vue'

defineProps<{ code: string; links?: Record<string, string> }>()
</script>

<template>
  <div class="sample">
    <pre tabindex="0"><Signature :code="code" :links="links" /></pre>
    <CopyButton :text="code" label="Copy code" />
  </div>
</template>

<style scoped>
.sample {
  position: relative;
  margin-top: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

pre {
  padding: 16px 52px 16px 18px;
  overflow-x: auto;
}

pre :deep(.signature) {
  color: var(--text);
  white-space: pre;
}

.sample > :last-child {
  position: absolute;
  top: 8px;
  right: 8px;
  background: var(--bg-sunken);
}
</style>
