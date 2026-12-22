<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'

export interface Line {
  id: number
  text: string
  kind?: 'command' | 'error' | 'note'
}

const props = defineProps<{ lines: Line[] }>()
const box = useTemplateRef('box')

watch(
  () => props.lines.length,
  () => nextTick(() => box.value?.scrollTo({ top: box.value.scrollHeight }))
)
</script>

<template>
  <div ref="box" class="console" role="log" aria-label="Server console">
    <TransitionGroup name="line">
      <p v-for="line in lines" :key="line.id" :class="line.kind">{{ line.text }}</p>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.console {
  height: 148px;
  padding: 12px 16px;
  overflow-y: auto;
  border-top: 1px solid var(--line);
  font: 12.5px/1.75 var(--mono);
  scrollbar-width: thin;
}

p {
  color: var(--muted);
  white-space: pre-wrap;
}

p:last-child {
  color: var(--text);
}

.command::before {
  color: var(--ember);
  content: '> ';
}

p.error {
  color: var(--bad);
}

/* Said by the page, not by the server. */
p.note {
  color: var(--good);
  font-family: var(--font);
  font-size: 14px;
}

.line-enter-active {
  transition:
    opacity 0.25s,
    transform 0.25s var(--ease);
}

.line-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
</style>
