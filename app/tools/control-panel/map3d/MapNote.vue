<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

/** A few words over the map about what was just done with the keys or the wheel. They go away by themselves. */
const text = ref('')
let timer = 0

function show(words: string, ms = 1400) {
  clearTimeout(timer)
  text.value = words
  timer = window.setTimeout(() => (text.value = ''), ms)
}

onBeforeUnmount(() => clearTimeout(timer))
defineExpose({ show })
</script>

<template>
  <div class="map-note" role="status">
    <Transition name="note"><p v-if="text">{{ text }}</p></Transition>
  </div>
</template>

<style scoped>
.map-note {
  position: absolute;
  z-index: 2;
  top: 14px;
  transform: translateX(-50%);
  pointer-events: none;
}

.map-note p {
  margin: 0;
  padding: 4px 10px;
  border-radius: 4px;
  background: rgb(12 14 16 / 0.82);
  color: #fff;
  font-size: 12px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.note-enter-active,
.note-leave-active {
  /* A fade isn't motion, so it stays for those who turned that off. */
  transition: opacity 0.15s ease-out !important;
}

.note-enter-from,
.note-leave-to {
  opacity: 0;
}
</style>
