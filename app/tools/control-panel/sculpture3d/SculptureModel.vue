<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { messageOf } from '../toasts'
import { SculptureView } from './sculpture-view'

/** A sculpture to turn around. */
const props = defineProps<{ url: string; shortName: string }>()
const canvas = useTemplateRef('canvas')
const problem = ref('')
let view: SculptureView | undefined
let observer: ResizeObserver | undefined
let isGone = false

onMounted(async () => {
  try {
    const file = new Uint8Array(await (await fetch(props.url)).arrayBuffer())
    if (isGone) return
    view = new SculptureView(canvas.value!, file, props.shortName)
    observer = new ResizeObserver(() => view?.resize())
    observer.observe(canvas.value!)
  } catch (error) {
    problem.value = messageOf(error)
  }
})
onBeforeUnmount(() => {
  isGone = true
  observer?.disconnect()
  view?.dispose()
})
</script>

<template>
  <p v-if="problem" class="small-text">{{ problem }}</p>
  <template v-else>
    <canvas ref="canvas" tabindex="0" role="img" aria-label="The sculpture in 3D. The arrow keys turn it." @keydown.left.prevent="view?.turn(-0.2)" @keydown.right.prevent="view?.turn(0.2)" />
    <p class="small-text">Drag to turn it, scroll to get closer. Its paint isn’t shown.</p>
  </template>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  height: 340px;
  border-radius: var(--radius);
  background: #45413b;
  cursor: grab;
}

canvas:active {
  cursor: grabbing;
}
</style>
