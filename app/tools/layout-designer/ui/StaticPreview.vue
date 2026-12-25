<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useItemIcons } from '../../rust-files/item-icons'
import type { LayoutData } from '../model/layout'
import { paintTree } from '../model/paint'
import { useSize } from '../state/browser'
import { iconOfId, loadItems } from '../state/items'
import { measureText } from '../state/measure'
import PreviewNode from './PreviewNode.vue'

/** `crop` zooms in on what is on the screen, so small windows can be read in a small picture. */
const props = defineProps<{ data: LayoutData; label: string; crop?: boolean }>()

const frame = ref<HTMLElement | null>(null)
const { width, height } = useSize(frame)

const hasIcons = computed(() => props.data.elements.some((x) => x.type === 'panel' && x.props.image?.kind === 'itemicon'))
useItemIcons(hasIcons)
watchEffect(() => {
  if (hasIcons.value) void loadItems()
})

const painted = computed(() => paintTree(props.data, iconOfId, measureText))

const view = computed(() => {
  const { size, nodes } = painted.value
  const whole = { x: 0, y: 0, w: size.w, h: size.h }
  if (!props.crop || !nodes.length) return whole

  const left = Math.min(...nodes.map((x) => x.x))
  const top = Math.min(...nodes.map((x) => x.y))
  const right = Math.max(...nodes.map((x) => x.x + x.w))
  const bottom = Math.max(...nodes.map((x) => x.y + x.h))
  // Keeps the shape of the screen and some room around the content.
  const share = Math.min(1, Math.max((right - left) / size.w, (bottom - top) / size.h) * 1.16)
  const w = size.w * share
  const h = size.h * share
  return { x: (left + right - w) / 2, y: (top + bottom - h) / 2, w, h }
})

const scale = computed(() => (width.value ? Math.min(width.value / view.value.w, height.value ? height.value / view.value.h : Infinity) : 0))
const move = computed(() => `translate(${-view.value.x * scale.value}px, ${-view.value.y * scale.value}px)`)
</script>

<template>
  <div ref="frame" class="preview" role="img" :aria-label="label" :style="{ aspectRatio: `${painted.size.w} / ${painted.size.h}` }">
    <div v-if="scale" class="stage" :style="{ transform: move, width: `${painted.size.w * scale}px`, height: `${painted.size.h * scale}px` }" aria-hidden="true">
      <PreviewNode v-for="node in painted.nodes" :key="node.key" :node="node" :scale="scale" />
    </div>
  </div>
</template>

<style scoped>
.preview {
  position: relative;
  overflow: hidden;
  background: #35322e;
  user-select: none;
}

.stage {
  position: absolute;
}
</style>
