<script setup lang="ts">
import { Plus } from '@lucide/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useItemIcons } from '../../rust-files/item-icons'
import { canvasDisplay, canvasHeight, canvasWidth } from '../model/geometry'
import { onWindow, trackPointer, useSize } from '../state/browser'
import { canvas, currentLayoutId, elements, gridSize, guides, openContextMenu, rectOf, rootElements, select, selectedIds } from '../state/document'
import { loadItems } from '../state/items'
import { isTypingTarget } from '../state/keybinds'
import { asBackdrop, cropBottom, cropLeft, cropRight, cropTop, layoutOpacity, stream, videoOpacity } from '../state/screenShare'
import { fitScale, pan, resetView, zoom, zoomAt } from '../state/view'
import { addItems } from './addItems'
import CanvasElement from './CanvasElement.vue'
import MenuButton from './MenuButton.vue'

const viewport = ref<HTMLElement | null>(null)
const frame = ref<HTMLElement | null>(null)
const { width, height } = useSize(viewport)

/** Room around the screen when it fits the pane. */
const MARGIN = 28

const gameW = computed(() => canvasWidth(canvas))
const gameH = computed(() => canvasHeight(canvas))
const display = computed(() => canvasDisplay(Math.max(0, width.value - MARGIN * 2), Math.max(0, height.value - MARGIN * 2), canvas))
const scale = computed(() => display.value.scale * zoom.value)

watch(
  () => display.value.scale,
  (value) => (fitScale.value = value),
  { immediate: true }
)
watch(currentLayoutId, resetView, { immediate: true })

const frameStyle = computed(() => ({
  width: `${display.value.displayW * zoom.value}px`,
  height: `${display.value.displayH * zoom.value}px`,
  transform: `translate(${pan.x}px, ${pan.y}px)`,
  '--layout-opacity': isBackdropOn.value ? layoutOpacity.value : 1,
}))

const gridStyle = computed(() => {
  const size = gridSize.value * scale.value
  return size < 6 ? { display: 'none' } : { backgroundSize: `${size}px ${size}px` }
})

// ---------- Zooming and moving the view ----------

function onWheel(e: WheelEvent) {
  // A held button is a drag, which counts in the scale it started with.
  if (e.buttons !== 0) return
  const box = viewport.value!.getBoundingClientRect()
  zoomAt(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2, Math.exp(-e.deltaY * 0.0015))
}

/** The screen never leaves the pane, and never leaves a gap when it is larger than the pane. */
function keepInView() {
  const maxX = Math.abs(display.value.displayW * zoom.value - width.value) / 2
  const maxY = Math.abs(display.value.displayH * zoom.value - height.value) / 2
  pan.x = Math.min(maxX, Math.max(-maxX, pan.x))
  pan.y = Math.min(maxY, Math.max(-maxY, pan.y))
}
watch([width, height, zoom, display], keepInView)

const isSpaceHeld = ref(false)
const isPanning = ref(false)

/** Runs before the elements see the press, so moving the view wins over moving one of them. */
function onPressFirst(e: PointerEvent) {
  if (e.button !== 1 && !(e.button === 0 && isSpaceHeld.value)) return
  e.preventDefault()
  e.stopPropagation()
  isPanning.value = true
  let last = { x: e.clientX, y: e.clientY }
  trackPointer(
    (e) => {
      pan.x += e.clientX - last.x
      pan.y += e.clientY - last.y
      last = { x: e.clientX, y: e.clientY }
      keepInView()
    },
    () => (isPanning.value = false)
  )
}

onWindow('keydown', (e) => {
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e) || (e.target as HTMLElement).closest('button, a, summary')) return
  e.preventDefault()
  isSpaceHeld.value = true
})
onWindow('keyup', (e) => e.key === ' ' && (isSpaceHeld.value = false))
onWindow('blur', () => (isSpaceHeld.value = false))

// ---------- Selecting with a box ----------

const band = ref<{ x: number; y: number; w: number; h: number } | null>(null)

function onFramePress(e: PointerEvent) {
  if (e.button !== 0) return
  const area = frame.value!.getBoundingClientRect()
  const from = { x: e.clientX - area.left, y: e.clientY - area.top }
  const isAdding = e.shiftKey

  trackPointer(
    (e) => {
      const x = e.clientX - area.left
      const y = e.clientY - area.top
      if (!band.value && Math.abs(x - from.x) < 3 && Math.abs(y - from.y) < 3) return
      band.value = { x: Math.min(x, from.x), y: Math.min(y, from.y), w: Math.abs(x - from.x), h: Math.abs(y - from.y) }
    },
    () => {
      const box = band.value
      band.value = null
      if (!box) return isAdding || select(null)
      const hits = rootElements.value.filter(({ id }) => {
        const rect = rectOf(id)
        if (!rect) return false
        const top = (gameH.value - rect.y - rect.h) * scale.value
        return rect.x * scale.value <= box.x + box.w && (rect.x + rect.w) * scale.value >= box.x && top <= box.y + box.h && top + rect.h * scale.value >= box.y
      })
      const ids = hits.map((x) => x.id)
      selectedIds.value = isAdding ? [...new Set([...selectedIds.value, ...ids])] : ids
    }
  )
}

const verticalGuide = computed(() => guides.v && { left: `${guides.v.x * scale.value}px`, top: `${(gameH.value - guides.v.y1) * scale.value}px`, height: `${(guides.v.y1 - guides.v.y0) * scale.value}px` })
const horizontalGuide = computed(() => guides.h && { top: `${(gameH.value - guides.h.y) * scale.value}px`, left: `${guides.h.x0 * scale.value}px`, width: `${(guides.h.x1 - guides.h.x0) * scale.value}px` })

// ---------- The game behind the layout ----------

const video = ref<HTMLVideoElement | null>(null)
const isBackdropOn = computed(() => !!stream.value && asBackdrop.value)
watch([stream, video], () => video.value && (video.value.srcObject = stream.value))
onMounted(() => video.value && (video.value.srcObject = stream.value))
// Only layouts with item icons need the list of items.
const hasIcons = () => elements.value.some((x) => x.type === 'panel' && x.props.image?.kind === 'itemicon')
useItemIcons(hasIcons)
watch(elements, () => hasIcons() && void loadItems(), { immediate: true, deep: 1 })

/** Cuts off the edges and stretches what is left over the whole screen. */
const videoStyle = computed(() => {
  const x = 1 / Math.max(0.05, 1 - (cropLeft.value + cropRight.value) / 100)
  const y = 1 / Math.max(0.05, 1 - (cropTop.value + cropBottom.value) / 100)
  return { opacity: videoOpacity.value, transform: `translate(${-x * cropLeft.value}%, ${-y * cropTop.value}%) scale(${x}, ${y})` }
})
</script>

<template>
  <div
    ref="viewport"
    class="viewport"
    :class="{ 'can-pan': isSpaceHeld && !isPanning, panning: isPanning }"
    @pointerdown.capture="onPressFirst"
    @pointerdown="$event.button === 1 || select(null)"
    @wheel.prevent="onWheel"
    @contextmenu.prevent="openContextMenu(null, $event.clientX, $event.clientY)"
  >
    <div ref="frame" class="frame" :style="frameStyle" @pointerdown.stop="onFramePress">
      <video v-show="isBackdropOn" ref="video" :style="videoStyle" autoplay muted playsinline />
      <div class="grid" :style="gridStyle" />
      <CanvasElement v-for="el in rootElements" :key="el.id" :element="el" :scale="scale" />
      <div v-if="verticalGuide" class="guide vertical" :style="verticalGuide" />
      <div v-if="horizontalGuide" class="guide horizontal" :style="horizontalGuide" />
      <div v-if="band" class="band" :style="{ left: `${band.x}px`, top: `${band.y}px`, width: `${band.w}px`, height: `${band.h}px` }" />
      <div v-if="!rootElements.length" class="start" @pointerdown.stop>
        <p>This is the player’s screen.</p>
        <MenuButton class="button" label="Add the first element" :icon="Plus" :items="addItems(null)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.viewport {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg-sunken);
}

.can-pan,
.can-pan :deep(*) {
  cursor: grab !important;
}

.panning,
.panning :deep(*) {
  cursor: grabbing !important;
}

.frame {
  position: relative;
  flex: none;
  overflow: hidden;
  outline: 1px solid var(--line-strong);
  background: #35322e;
}

video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background: #000;
  object-fit: fill;
  transform-origin: 0 0;
  pointer-events: none;
}

.grid {
  position: absolute;
  inset: 0;
  background-image: linear-gradient(rgb(255 255 255 / 0.05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.05) 1px, transparent 1px);
  pointer-events: none;
}

.guide {
  position: absolute;
  z-index: 3;
  background: var(--info);
  pointer-events: none;
}

.guide.vertical {
  width: 1px;
}

.guide.horizontal {
  height: 1px;
}

.band {
  position: absolute;
  z-index: 4;
  border: 1px solid var(--ember);
  background: var(--ember-tint);
  pointer-events: none;
}

.start {
  position: absolute;
  inset: 0;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 14px;
  color: var(--muted);
}
</style>
