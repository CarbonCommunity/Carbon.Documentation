<script setup lang="ts">
import { Check, Copy } from '@lucide/vue'
import { ref } from 'vue'

const props = defineProps<{ text: string; label?: string }>()
const isCopied = ref(false)

async function copy() {
  await navigator.clipboard.writeText(props.text)
  isCopied.value = true
  setTimeout(() => (isCopied.value = false), 1600)
}
</script>

<template>
  <button type="button" class="copy-button" :aria-label="label ?? `Copy ${text}`" :title="isCopied ? 'Copied' : 'Copy'" @click="copy">
    <Check v-if="isCopied" :size="16" /><Copy v-else :size="16" />
  </button>
</template>

<style scoped>
.copy-button {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: var(--radius);
  color: var(--faint);
}

.copy-button:hover {
  background: var(--raised);
  color: var(--text);
}
</style>
