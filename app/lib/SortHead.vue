<script setup lang="ts">
import { ArrowDown, ArrowUp } from '@lucide/vue'
import { computed } from 'vue'
import type { Sort } from './sort'

/** The heading of a column. Pressing it sorts by that column. */
const props = defineProps<{ sort: Sort; by: string; as?: 'th' | 'span'; /** Above a list that isn't a table */ isPlain?: boolean; /** Numbers end at the right edge, so the arrow goes before the words. */ isRight?: boolean }>()

const column = computed(() => props.sort.columns[props.by]!)
const isActive = computed(() => props.sort.key === props.by)
const direction = computed(() => (!isActive.value ? 'none' : props.sort.isDown ? 'descending' : 'ascending'))
</script>

<template>
  <component :is="as ?? 'span'" :role="isPlain ? undefined : 'columnheader'" :scope="as === 'th' ? 'col' : undefined" :aria-sort="isPlain ? undefined : direction" class="sort-head" :class="{ right: isRight }">
    <button type="button" :title="column.hint" :class="{ active: isActive }" :aria-pressed="isPlain ? isActive : undefined" @click="sort.press(by)">
      {{ column.label }}<component :is="sort.isDown ? ArrowDown : ArrowUp" v-if="isActive" :size="12" aria-hidden="true" /><span v-if="isPlain && isActive" class="sr-only">, {{ direction }}</span>
    </button>
  </component>
</template>

<style scoped>
.sort-head {
  min-width: 0;
}

button {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 100%;
  color: inherit;
  font: inherit;
  text-align: inherit;
  white-space: nowrap;
}

.right {
  text-align: right;
}

.right button {
  flex-direction: row-reverse;
}

button:hover,
.active {
  color: var(--text);
}

svg {
  flex: none;
}
</style>
