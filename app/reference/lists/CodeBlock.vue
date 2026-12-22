<script setup lang="ts">
import { computed } from 'vue'
import { tokenize } from './csharp'

const props = defineProps<{ code: string }>()
const tokens = computed(() => tokenize(props.code))
</script>

<template>
  <!-- The class and the button make this look and copy like the code blocks in Markdown. -->
  <div class="language-csharp">
    <button type="button" class="copy" title="Copy code" aria-label="Copy code"></button>
    <pre tabindex="0"><code><span v-for="(token, index) in tokens" :key="index" :class="token.kind">{{ token.text }}</span></code></pre>
  </div>
</template>

<style scoped>
.comment {
  color: var(--faint);
}

.keyword {
  color: var(--muted);
}

.string {
  color: var(--good);
}

.name {
  color: var(--warn);
}
</style>
