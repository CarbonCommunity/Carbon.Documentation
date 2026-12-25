<script setup lang="ts">
import { X } from '@lucide/vue'
import { ref } from 'vue'

/** Shows a picture over the page. Scroll or pinch to zoom, drag to move, click to close. */
const MAX_ZOOM = 10
/** How far a pointer may move, in pixels, and still count as a click. */
const CLICK_SLACK = 5

const dialog = ref<HTMLDialogElement>()
const picture = ref<HTMLImageElement>()
const photo = ref({ src: '', alt: '' })
const view = ref({ x: 0, y: 0, zoom: 1 })
const dragging = ref(false)

const pointers = new Map<number, { x: number; y: number }>()
let start = { x: 0, y: 0 }
let moved = false

function open(image: HTMLImageElement) {
  photo.value = { src: image.currentSrc || image.src, alt: image.alt }
  reset()
  dialog.value!.showModal()
}

function reset() {
  view.value = { x: 0, y: 0, zoom: 1 }
  pointers.clear()
  dragging.value = false
  moved = false
}

/** Moves the picture, but never so far that it gets lost off screen. */
function place(x: number, y: number, zoom: number) {
  const width = (picture.value!.offsetWidth * zoom) / 2
  const height = (picture.value!.offsetHeight * zoom) / 2
  view.value = { x: Math.max(-width, Math.min(width, x)), y: Math.max(-height, Math.min(height, y)), zoom }
}

/** Zooms so that the spot under the pointer stays where it is. */
function zoomAt(clientX: number, clientY: number, factor: number) {
  const { x, y, zoom } = view.value
  const next = Math.max(1, Math.min(MAX_ZOOM, zoom * factor))
  const px = clientX - innerWidth / 2
  const py = clientY - innerHeight / 2
  place(px - ((px - x) * next) / zoom, py - ((py - y) * next) / zoom, next)
}

function onWheel(event: WheelEvent) {
  const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY
  // Browsers report a trackpad pinch as a wheel with ctrl held, in much smaller steps.
  zoomAt(event.clientX, event.clientY, Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002)))
}

function onDown(event: PointerEvent) {
  if (event.button !== 0) return
  if (!pointers.size) {
    moved = false
    start = { x: event.clientX, y: event.clientY }
  } else {
    moved = true
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  dialog.value!.setPointerCapture(event.pointerId)
}

function onMove(event: PointerEvent) {
  const before = pointers.get(event.pointerId)
  if (!before) return
  if (!moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < CLICK_SLACK) return
  moved = true
  dragging.value = true
  const now = { x: event.clientX, y: event.clientY }
  const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1]
  const share = other ? 0.5 : 1
  place(view.value.x + (now.x - before.x) * share, view.value.y + (now.y - before.y) * share, view.value.zoom)
  if (other) {
    const distance = Math.hypot(before.x - other.x, before.y - other.y)
    if (distance > 0) zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, Math.hypot(now.x - other.x, now.y - other.y) / distance)
  }
  pointers.set(event.pointerId, now)
}

function onUp(event: PointerEvent) {
  pointers.delete(event.pointerId)
  if (!pointers.size) dragging.value = false
}

function onClick() {
  // Letting go after a drag is also a click.
  if (!moved) dialog.value!.close()
  moved = false
}

function onKey(event: KeyboardEvent) {
  const factor = { '+': 1.4, '=': 1.4, '-': 1 / 1.4 }[event.key]
  if (factor) zoomAt(innerWidth / 2, innerHeight / 2, factor)
  else if (event.key === '0') reset()
}

defineExpose({ open })
</script>

<template>
  <dialog
    ref="dialog"
    class="viewer"
    :class="{ dragging }"
    :aria-label="photo.alt || 'Photo'"
    @wheel.prevent="onWheel"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @click="onClick"
    @keydown="onKey"
    @close="reset"
  >
    <img v-if="photo.src" ref="picture" :src="photo.src" :alt="photo.alt" draggable="false" :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }" />
    <button type="button" aria-label="Close" @pointerdown.stop @click.stop="dialog!.close()"><X :size="20" /></button>
    <p aria-hidden="true">Scroll or pinch to zoom, drag to move, click to close</p>
  </dialog>
</template>

<style scoped>
.viewer {
  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  overflow: hidden;
  background: rgb(8 8 7 / 0.93);
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.viewer[open] {
  display: grid;
  place-items: center;
}

.viewer.dragging {
  cursor: grabbing;
}

.viewer::backdrop {
  background: none;
}

img {
  width: auto;
  max-width: 96vw;
  height: auto;
  max-height: 92dvh;
}

button {
  position: absolute;
  top: 14px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: rgb(20 19 18 / 0.85);
  color: var(--text);
  cursor: pointer;
}

button:hover {
  border-color: var(--ember);
}

p {
  position: absolute;
  bottom: 12px;
  left: 50%;
  width: max-content;
  max-width: calc(100vw - 24px);
  padding: 5px 12px;
  border-radius: var(--radius);
  background: rgb(20 19 18 / 0.85);
  color: #cdc6bc;
  font-size: 13px;
  text-align: center;
  pointer-events: none;
  transform: translateX(-50%);
}
</style>
