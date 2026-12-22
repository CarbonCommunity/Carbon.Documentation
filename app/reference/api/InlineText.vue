<script setup lang="ts">
import { computed } from 'vue'

/** Text from a comment in Carbon's source, where `code` is in backticks. */
const props = defineProps<{ text: string; links?: Record<string, string> }>()

const parts = computed(() =>
  props.text.split(/(`[^`]+`)/).map((part) => {
    const code = /^`(.+)`$/.exec(part)?.[1]
    return { text: code ?? part, isCode: code !== undefined, slug: code && props.links?.[code] }
  })
)
</script>

<template>
  <span class="inline-text"
    ><template v-for="(part, index) in parts" :key="index"
      ><a v-if="part.slug" :href="`/api/${part.slug}`"
        ><code>{{ part.text }}</code></a
      ><code v-else-if="part.isCode">{{ part.text }}</code
      ><template v-else>{{ part.text }}</template></template
    ></span
  >
</template>

<style scoped>
.inline-text {
  white-space: pre-line;
}
</style>
