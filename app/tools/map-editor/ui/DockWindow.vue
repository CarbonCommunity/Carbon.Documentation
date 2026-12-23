<script setup lang="ts">
import { ChevronDown, ChevronRight, X } from '@lucide/vue'
import { computed } from 'vue'
import { TITLE, type WindowId, type Workspace } from './workspace'

const props = defineProps<{ id: WindowId; title: string; workspace: Workspace }>()
const { workspace } = props
const state = workspace.get(props.id)
const box = computed(() => workspace.boxes.value.get(props.id))
const isFloating = computed(() => state.place === 'float' || workspace.dragged.value === props.id)

/** Follows the pointer until it is let go. */
function follow(event: PointerEvent, onMove: (x: number, y: number) => void, onEnd: (isCancelled: boolean) => void) {
  const target = event.currentTarget as HTMLElement
  const area = target.closest('.workspace')!.getBoundingClientRect()
  target.setPointerCapture(event.pointerId)
  const move = (e: PointerEvent) => onMove(e.clientX - area.left, e.clientY - area.top)
  const end = (isCancelled: boolean) => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
    target.removeEventListener('pointercancel', cancel)
    removeEventListener('keydown', key, true)
    onEnd(isCancelled)
  }
  const up = () => end(false)
  const cancel = () => end(true)
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopImmediatePropagation()
    end(true)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
  target.addEventListener('pointercancel', cancel)
  addEventListener('keydown', key, true)
}

function drag(event: PointerEvent) {
  if (event.button !== 0 || workspace.isNarrow.value) return
  const area = (event.currentTarget as HTMLElement).closest('.workspace')!.getBoundingClientRect()
  const start = { x: event.clientX - area.left, y: event.clientY - area.top }
  const from = { ...box.value! }
  const before = { ...state }
  let isMoving = false
  follow(event, (x, y) => {
    if (!isMoving && Math.hypot(x - start.x, y - start.y) < 4) return
    if (!isMoving) workspace.grab(props.id)
    isMoving = true
    workspace.move(from.x + x - start.x, Math.max(0, from.y + y - start.y), { x, y })
  }, (isCancelled) => {
    if (!isMoving) return
    workspace.release(isCancelled)
    if (isCancelled) Object.assign(state, before)
  })
}

function resize(event: PointerEvent) {
  const from = { ...box.value! }
  follow(event, (x, y) => {
    state.width = Math.max(200, x - from.x)
    state.height = Math.max(120, y - from.y)
  }, () => {})
}
</script>

<template>
  <section v-if="box" class="dock-window" :class="{ floating: isFloating }" :aria-label="title" :style="{ transform: `translate(${box.x}px, ${box.y}px)`, width: `${box.width}px`, height: `${box.height}px`, zIndex: isFloating ? 10 + state.z : 2 }" @pointerdown.capture="workspace.raise(id)">
    <header :style="{ height: `${TITLE}px` }" title="Drag to move or dock. Double click to fold" @pointerdown="drag" @dblclick="state.isCollapsed = !state.isCollapsed">
      <button type="button" class="tiny" :aria-label="state.isCollapsed ? 'Unfold' : 'Fold'" :aria-expanded="!state.isCollapsed" @pointerdown.stop @dblclick.stop @click="state.isCollapsed = !state.isCollapsed"><component :is="state.isCollapsed ? ChevronRight : ChevronDown" :size="13" /></button>
      <h2>{{ title }}</h2>
      <slot name="actions" />
      <button type="button" class="tiny" aria-label="Close" @pointerdown.stop @dblclick.stop @click="state.isOpen = false"><X :size="13" /></button>
    </header>
    <div v-show="!state.isCollapsed" class="content"><slot /></div>
    <span v-if="isFloating && !state.isCollapsed" class="corner" @pointerdown.stop="resize" />
  </section>
</template>

<style scoped>
.dock-window {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface);
  contain: strict;
}

.floating {
  border-color: var(--line-strong);
  border-radius: 5px;
  box-shadow: 0 6px 22px rgb(0 0 0 / 0.45);
}

header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  background: var(--raised);
  cursor: grab;
  touch-action: none;
  user-select: none;
}

header:active {
  cursor: grabbing;
}

h2 {
  flex: 1;
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.corner {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  background: linear-gradient(135deg, transparent 55%, var(--faint) 55%, var(--faint) 65%, transparent 65%, transparent 78%, var(--faint) 78%, var(--faint) 88%, transparent 88%);
  cursor: nwse-resize;
  touch-action: none;
}
</style>
