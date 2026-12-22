<script lang="ts">
import { reactive } from 'vue'

/** Which groups were opened or closed by hand. Stays while elements are selected one after another. */
const choices = reactive(new Map<string, boolean>())
</script>

<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { computed, useId } from 'vue'

const props = defineProps<{ title: string; closed?: boolean }>()
const id = useId()
const isOpen = computed(() => choices.get(props.title) ?? !props.closed)
</script>

<template>
  <section>
    <h3>
      <button type="button" :aria-expanded="isOpen" :aria-controls="id" @click="choices.set(title, !isOpen)"><ChevronRight :size="14" :class="{ open: isOpen }" />{{ title }}</button>
    </h3>
    <div v-if="isOpen" :id="id" class="content"><slot /></div>
  </section>
</template>

<style scoped>
section {
  border-bottom: 1px solid var(--line);
}

h3 {
  font-size: 13.5px;
  font-stretch: 100%;
  letter-spacing: 0;
}

button {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  padding: 10px 10px 10px 8px;
  font-weight: 600;
  text-align: left;
}

button:hover {
  background: var(--surface);
}

button:focus-visible {
  outline-offset: -2px;
}

svg {
  color: var(--faint);
}

svg.open {
  rotate: 90deg;
}

.content {
  display: grid;
  gap: 9px;
  padding: 2px 12px 16px;
}
</style>
