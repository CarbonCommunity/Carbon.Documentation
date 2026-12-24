<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { landformOf } from '../model/stamps'
import { type LandformId, shade, type Stamp } from '../terrain/landforms'

/** What a stamp looks like from above. */
const props = defineProps<{ stamp?: Stamp; landform?: LandformId }>()
const canvas = useTemplateRef('canvas')
const SIZE = 96

watch([canvas, () => props.stamp], async ([target, stamp]) => {
  if (!target) return
  const shape = stamp ?? (await landformOf(props.landform!, 1, 192))
  target.getContext('2d')!.putImageData(shade(shape, SIZE), 0, 0)
}, { flush: 'post' })
</script>

<template>
  <canvas ref="canvas" :width="SIZE" :height="SIZE" aria-hidden="true" />
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 1px;
  background: var(--well);
}
</style>
