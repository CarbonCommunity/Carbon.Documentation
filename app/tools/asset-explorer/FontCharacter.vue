<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import { type FontPainter, hexOf } from './font-painter'

/** One character of a font. */
const props = defineProps<{ painter: FontPainter; code: number }>()
const canvas = useTemplateRef('canvas')

onMounted(() => props.painter.paint(canvas.value!, String.fromCodePoint(props.code), { size: 23, width: 40, height: 38, color: [237, 232, 226], isCentered: true }))
</script>

<template>
  <button type="button" :aria-label="`Copy U+${hexOf(code)}`" :title="`U+${hexOf(code)}`"><canvas ref="canvas" /></button>
</template>

<style scoped>
button {
  display: grid;
  place-items: center;
  height: 42px;
  border-radius: var(--radius);
  overflow: hidden;
}

button:hover {
  background: var(--raised);
}

canvas {
  width: 40px;
  height: 38px;
}
</style>
