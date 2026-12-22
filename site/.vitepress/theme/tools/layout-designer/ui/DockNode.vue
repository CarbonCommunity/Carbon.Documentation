<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed, ref } from 'vue'
import { trackPointer } from '../state/browser'
import { saveTree, setCollapsed, setSizes } from '../state/dock'
import { leavesOf, titlesOf, type DockNode as Node } from '../state/dockTree'
import DockPane from './DockPane.vue'

/** `canFold` is for a side column, which can shrink to a strip at the edge. */
const props = defineProps<{ node: Node; canFold?: boolean }>()
defineEmits<{ fold: [] }>()

const root = ref<HTMLElement | null>(null)
const isRow = computed(() => props.node.type === 'split' && props.node.dir === 'row')
const isStrip = (child: Node) => isRow.value && !!child.collapsed
const canFoldChild = (child: Node) => isRow.value && !leavesOf(child).includes('canvas')

/** Neither side of a divider gets smaller than this part of the two together. */
const SMALLEST = 0.12

function resize(index: number, by: number) {
  if (props.node.type !== 'split') return
  const sizes = [...props.node.sizes]
  const both = sizes[index - 1] + sizes[index]
  sizes[index - 1] = Math.min(both * (1 - SMALLEST), Math.max(both * SMALLEST, sizes[index - 1] + by))
  sizes[index] = both - sizes[index - 1]
  setSizes(props.node, sizes)
}

/** How much size one pixel is. Strips have a fixed width and don't count. */
function sizePerPixel() {
  if (props.node.type !== 'split') return 0
  const { children, sizes } = props.node
  const total = children.reduce((sum, child, i) => sum + (isStrip(child) ? 0 : sizes[i]), 0)
  const box = root.value!.getBoundingClientRect()
  return total / Math.max(1, isRow.value ? box.width : box.height)
}

function startResize(e: PointerEvent, index: number) {
  e.preventDefault()
  let last = isRow.value ? e.clientX : e.clientY
  const perPixel = sizePerPixel()
  trackPointer((e) => {
    const now = isRow.value ? e.clientX : e.clientY
    resize(index, (now - last) * perPixel)
    last = now
  }, saveTree)
}

function onDividerKey(e: KeyboardEvent, index: number) {
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
  if (!step) return
  e.preventDefault()
  e.stopPropagation()
  resize(index, step * 16 * sizePerPixel())
  saveTree()
}
</script>

<template>
  <div v-if="node.type === 'split'" ref="root" class="split" :class="node.dir">
    <template v-for="(child, i) in node.children" :key="leavesOf(child).join()">
      <div
        v-if="i && !isStrip(child) && !isStrip(node.children[i - 1])"
        class="divider"
        role="separator"
        tabindex="0"
        :aria-orientation="isRow ? 'vertical' : 'horizontal'"
        :aria-label="`Size of ${titlesOf(child).join(' and ')}`"
        @pointerdown="startResize($event, i)"
        @keydown="onDividerKey($event, i)"
      />
      <button v-if="isStrip(child)" type="button" class="strip" :aria-label="`Show ${titlesOf(child).join(' and ')}`" @click="setCollapsed(child, false)">
        <component :is="i ? ChevronLeft : ChevronRight" :size="15" /><span>{{ titlesOf(child).join(', ') }}</span>
      </button>
      <div v-else class="cell" :style="{ flexGrow: node.sizes[i] }"><DockNode :node="child" :can-fold="canFoldChild(child)" @fold="setCollapsed(child, true)" /></div>
    </template>
  </div>
  <DockPane v-else :node="node" :can-fold="canFold" @fold="$emit('fold')" />
</template>

<style scoped>
.split {
  display: flex;
  width: 100%;
  height: 100%;
}

.split.col {
  flex-direction: column;
}

.cell {
  flex-basis: 0;
  min-width: 0;
  min-height: 0;
}

.divider {
  position: relative;
  z-index: 5;
  flex: none;
  width: 1px;
  background: var(--line);
  cursor: col-resize;
  touch-action: none;
}

.col > .divider {
  width: auto;
  height: 1px;
  cursor: row-resize;
}

/* A line is hard to grab, so the area around it counts too. */
.divider::after {
  content: '';
  position: absolute;
  inset: 0 -4px;
}

.col > .divider::after {
  inset: -4px 0;
}

.divider:hover::after,
.divider:active::after {
  background: var(--ember-line);
}

.strip {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: 30px;
  padding-top: 11px;
  border-inline: 1px solid var(--line);
  color: var(--muted);
  font-size: 13px;
}

.strip:hover {
  background: var(--surface);
  color: var(--text);
}

.strip span {
  writing-mode: vertical-rl;
}
</style>
