<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import type { MapSettings } from '../../control-panel/map3d/settings'
import CameraFields from './CameraFields.vue'

/** The camera's settings, in one small panel below its button. */
defineProps<{ graphics: MapSettings; isWalking: boolean }>()
const emit = defineEmits<{ close: [] }>()
const root = useTemplateRef('root')
onMounted(() => root.value?.focus({ preventScroll: true }))
</script>

<template>
  <section id="camera-panel" ref="root" class="view panel-body" tabindex="-1" aria-label="Camera" @keydown.esc.stop.prevent="emit('close')">
    <CameraFields :graphics="graphics" :is-walking="isWalking" />
  </section>
</template>

<style scoped>
.map-editor .view.panel-body.panel-body {
  position: absolute;
  z-index: 30;
  width: 262px;
  max-width: 100%;
  overflow-y: auto;
  margin: 0;
  padding: 8px 11px 11px;
  border: solid var(--edge);
  border-width: 0 1px 1px;
  outline: none;
  background: var(--glass);
  backdrop-filter: var(--frost);
  scrollbar-width: thin;
}
</style>
