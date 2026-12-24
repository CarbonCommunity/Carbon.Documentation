<script setup lang="ts">
import { ChevronDown, ChevronUp, PictureInPicture2, X } from '@lucide/vue'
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
  <section v-if="box" class="dock-window" :data-window="id" :class="{ floating: isFloating }" :aria-label="title" :style="{ transform: `translate(${box.x}px, ${box.y}px)`, width: `${box.width}px`, height: `${box.height}px`, zIndex: isFloating ? 10 + state.z : 2 }" @pointerdown.capture="workspace.raise(id)">
    <header :style="{ height: `${TITLE}px` }" title="Drag to move or dock it. Double click folds it" @pointerdown="drag" @dblclick="state.isCollapsed = !state.isCollapsed">
      <h2>{{ title }}</h2>
      <slot name="actions" />
      <button type="button" class="tiny" :aria-label="state.isCollapsed ? 'Unfold' : 'Fold'" :title="state.isCollapsed ? 'Unfold' : 'Fold'" :aria-expanded="!state.isCollapsed" @pointerdown.stop @dblclick.stop @click="state.isCollapsed = !state.isCollapsed"><component :is="state.isCollapsed ? ChevronDown : ChevronUp" :size="13" /></button>
      <button v-if="!workspace.isNarrow.value" type="button" class="tiny" :aria-label="isFloating ? 'Dock it' : 'Make it a window of its own'" :title="isFloating ? 'Dock it' : 'Make it a window of its own'" @pointerdown.stop @dblclick.stop @click="workspace.toggleFloat(id)"><PictureInPicture2 :size="13" /></button>
      <button type="button" class="tiny" aria-label="Close" title="Close. The Windows menu opens it again" @pointerdown.stop @dblclick.stop @click="state.isOpen = false"><X :size="13" /></button>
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
  border: solid var(--edge);
  border-width: 0 1px 1px 0;
  background: var(--panel);
  contain: strict;
}

.floating {
  border-width: 1px;
  border-color: var(--line-strong);
  border-radius: 3px;
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.55);
}

header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 1px;
  padding: 0 5px 0 9px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

header:active {
  cursor: grabbing;
}

h2 {
  position: relative;
  flex: 1;
  align-self: stretch;
  overflow: hidden;
  font-size: 12px;
  font-weight: 720;
  line-height: 24px;
  letter-spacing: 0.035em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

h2::after {
  position: absolute;
  bottom: 1px;
  left: 0;
  width: 16px;
  height: 2px;
  background: var(--ember);
  content: '';
}

/* Only there when someone is at the window, so the titles stay calm. */
.tiny {
  opacity: 0.55;
}

.dock-window:hover .tiny,
.tiny:focus-visible {
  opacity: 1;
}

.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
  container-type: inline-size;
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
