<script setup lang="ts">
import type { Box, PaintNode } from '../model/paint'
import ElementPaint from './ElementPaint.vue'

const props = defineProps<{ node: PaintNode; scale: number }>()

const place = ({ x, y, w, h }: Box) => ({ left: `${x * props.scale}px`, top: `${y * props.scale}px`, width: `${w * props.scale}px`, height: `${h * props.scale}px` })
</script>

<template>
  <div class="node" :style="place(node)">
    <ElementPaint :paint="node.paint" :scale="scale" />
    <div class="children" :class="{ clips: node.clips }">
      <PreviewNode v-for="child in node.children" :key="child.key" :node="child" :scale="scale" />
      <div v-for="box in node.repeated" :key="box.key" class="node" :style="place(box)"><ElementPaint :paint="box.paint" :scale="scale" /></div>
    </div>
    <div v-if="node.paint.border" class="children" :style="{ boxShadow: `inset 0 0 0 ${node.paint.border.width * scale}px ${node.paint.border.color}` }" />
  </div>
</template>

<style scoped>
.node {
  position: absolute;
}

.children {
  position: absolute;
  inset: 0;
}

.clips {
  overflow: hidden;
}
</style>
