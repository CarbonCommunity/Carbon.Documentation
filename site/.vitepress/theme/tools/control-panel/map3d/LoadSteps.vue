<script setup lang="ts">
import { Check, Circle, LoaderCircle } from '@lucide/vue'

export interface LoadStep {
  text: string
  /** How far it is, for the step that is running. */
  detail?: string
  /** 0 to 1, where the amount of work is known. */
  part?: number
  state: 'done' | 'running' | 'waiting'
}

defineProps<{ steps: LoadStep[] }>()
</script>

<template>
  <ol class="steps" role="status">
    <li v-for="step in steps" :key="step.text" :class="step.state">
      <Check v-if="step.state === 'done'" :size="15" />
      <LoaderCircle v-else-if="step.state === 'running'" :size="15" class="spin" />
      <Circle v-else :size="15" />
      <span>{{ step.text }}</span>
      <template v-if="step.state === 'running'">
        <small v-if="step.detail">{{ step.detail }}</small>
        <progress v-if="step.part !== undefined" :value="step.part" :aria-label="step.text" />
      </template>
    </li>
  </ol>
</template>

<style scoped>
.steps {
  display: grid;
  gap: 8px;
  width: 288px;
  max-width: 100%;
  padding: 14px 16px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg);
  font-size: 14px;
  line-height: 1.45;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 15px minmax(0, 1fr) auto;
  gap: 0 10px;
  align-items: center;
}

.done {
  color: var(--muted);
}

.done svg {
  color: var(--good);
}

.waiting {
  color: var(--faint);
}

.running svg {
  color: var(--ember);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

small {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

progress {
  grid-column: 2 / -1;
  width: 100%;
  height: 3px;
  margin-top: 6px;
  overflow: hidden;
  border: 0;
  border-radius: 2px;
  background: var(--line);
  appearance: none;
}

progress::-webkit-progress-bar {
  background: var(--line);
}

progress::-webkit-progress-value {
  background: var(--ember);
}

progress::-moz-progress-bar {
  background: var(--ember);
}
</style>
