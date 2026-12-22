<script setup lang="ts">
import { Minus, Plus } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { EntityFilter, EntityPlace } from '../../server/calls'
import { gridOf, gridSquare } from '../map3d/world/places'
import { usePanel } from '../panel'
import { messageOf } from '../toasts'
import Notice from '../ui/Notice.vue'
import { useMapView } from '../use-map-view'

/** Every entity that is listed as a dot on the map of the server. Drawn on a canvas, because there can be thousands. */
const props = defineProps<{
  places: EntityPlace[]
  colorOf: (place: EntityPlace) => string
  /** What to say about the dot the pointer is on. */
  describe: (place: EntityPlace) => { title: string; text: string }
  selected: EntityPlace | null
  /** Shown in the list. The other way round it is emitted. */
  hovered: string
  area?: EntityFilter['area']
  /** Where the selected one would go. */
  target: EntityPlace['position'] | null
  /** The next press says where the area is. */
  isPlacing: boolean
}>()
const emit = defineEmits<{ pick: [netId: string]; hover: [netId: string]; place: [at: { x: number; z: number }]; view: [bounds: Bounds | null] }>()

/** World coordinates of the part on screen. */
export interface Bounds {
  west: number
  east: number
  south: number
  north: number
}

const MAX_ZOOM = 48
/** How near the pointer has to be to a dot, in pixels. */
const REACH = 11

const { session } = usePanel()
const box = useTemplateRef('box')
const canvas = useTemplateRef('canvas')
const problem = ref('')
const image = shallowRef<HTMLImageElement | null>(null)
const map = computed(() => session.data.map)
const world = computed(() => map.value?.info.worldSize ?? 0)

const { size, view, zoom, reset, focus, handlers } = useMapView(box, { maxZoom: MAX_ZOOM, onTap: tap })

async function load() {
  problem.value = ''
  try {
    await session.loadMap()
  } catch (error) {
    problem.value = messageOf(error)
  }
}

watch(
  map,
  (now) => {
    image.value = null
    if (!now) return
    const next = new Image()
    next.onload = () => now === map.value && (image.value = next)
    next.src = now.url
  },
  { immediate: true }
)

// ---------- Between the world and the screen ----------

const toX = (x: number) => view.x + (x / world.value + 0.5) * size.value * view.zoom
const toY = (z: number) => view.y + (0.5 - z / world.value) * size.value * view.zoom
const pixelsPerMetre = () => (size.value * view.zoom) / world.value

function toWorld(event: PointerEvent) {
  const { left, top } = box.value!.getBoundingClientRect()
  const side = size.value * view.zoom
  return { x: ((event.clientX - left - view.x) / side - 0.5) * world.value, z: (0.5 - (event.clientY - top - view.y) / side) * world.value }
}

function nearest(event: PointerEvent) {
  const { x, z } = toWorld(event)
  let best: EntityPlace | null = null
  let distance = REACH / pixelsPerMetre()
  for (const place of props.places) {
    const away = Math.hypot(place.position[0] - x, place.position[2] - z)
    if (away <= distance) [best, distance] = [place, away]
  }
  return best
}

function tap(event: PointerEvent) {
  if (!world.value) return
  if (props.isPlacing) return emit('place', toWorld(event))
  const place = nearest(event)
  if (place) emit('pick', place.netId)
}

const pointed = shallowRef<EntityPlace | null>(null)
function point(event: PointerEvent) {
  if (!world.value || event.pointerType === 'touch') return
  const next = props.isPlacing || event.buttons ? null : nearest(event)
  if (next?.netId === pointed.value?.netId) return
  pointed.value = next
  emit('hover', next?.netId ?? '')
}
function leave() {
  pointed.value = null
  emit('hover', '')
}

/** What has a label: the one under the pointer, here or in the list. */
const labeled = computed(() => pointed.value ?? (props.hovered ? (props.places.find((x) => x.netId === props.hovered) ?? null) : null))
const label = computed(() => {
  const place = labeled.value
  if (!place || !world.value) return null
  return { ...props.describe(place), x: toX(place.position[0]), y: toY(place.position[2]) }
})

/** Moves the map there, and closer when it's far out. */
function show([x, , z]: EntityPlace['position'], metres = 400) {
  if (!world.value) return
  focus(x / world.value + 0.5, 0.5 - z / world.value, Math.max(view.zoom, world.value / metres))
}
defineExpose({ show, showAll: reset })

// ---------- Drawing ----------

const sprites = new Map<string, HTMLCanvasElement>()

/** Pictures of dots are much faster to draw than circles. */
function sprite(color: string, radius: number, ratio: number) {
  const key = `${color} ${radius} ${ratio}`
  let dot = sprites.get(key)
  if (!dot) {
    dot = document.createElement('canvas')
    dot.width = dot.height = Math.ceil((radius + 1.5) * 2 * ratio)
    const context = dot.getContext('2d')!
    context.scale(ratio, ratio)
    context.beginPath()
    context.arc(radius + 1.5, radius + 1.5, radius, 0, Math.PI * 2)
    context.fillStyle = color
    context.fill()
    context.lineWidth = 1.2
    context.strokeStyle = 'rgb(15 14 14 / 0.85)'
    context.stroke()
    sprites.set(key, dot)
  }
  return dot
}

function drawGrid(context: CanvasRenderingContext2D, width: number, height: number) {
  const { across, square } = gridOf(world.value)
  const step = square * pixelsPerMetre()
  if (across < 1 || step < 14) return
  const side = size.value * view.zoom
  context.strokeStyle = 'rgb(255 255 255 / 0.11)'
  context.lineWidth = 1
  context.beginPath()
  for (let i = 0; i <= across; i++) {
    const [x, y] = [Math.round(view.x + i * step) + 0.5, Math.round(view.y + i * step) + 0.5]
    context.moveTo(x, view.y)
    context.lineTo(x, view.y + side)
    context.moveTo(view.x, y)
    context.lineTo(view.x + side, y)
  }
  context.stroke()
  if (step < 44) return
  context.font = `600 11px ${font}`
  context.textAlign = 'left'
  context.textBaseline = 'top'
  context.fillStyle = 'rgb(255 255 255 / 0.5)'
  for (let column = 0; column < across; column++) {
    const x = view.x + column * step
    if (x < -step || x > width) continue
    for (let row = 0; row < across; row++) {
      const y = view.y + row * step
      if (y > -step && y < height) context.fillText(gridSquare([(column + 0.5) * square - world.value / 2, 0, world.value / 2 - (row + 0.5) * square], world.value), x + 5, y + 5)
    }
  }
}

let font = 'sans-serif'

function draw() {
  const context = canvas.value?.getContext('2d')
  if (!context || !box.value || !world.value) return
  const { clientWidth: width, clientHeight: height } = box.value
  const ratio = Math.min(devicePixelRatio, 2)
  if (canvas.value!.width !== Math.round(width * ratio) || canvas.value!.height !== Math.round(height * ratio)) {
    canvas.value!.width = Math.round(width * ratio)
    canvas.value!.height = Math.round(height * ratio)
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  const side = size.value * view.zoom
  if (image.value) context.drawImage(image.value, view.x, view.y, side, side)
  // Dots have to stand out from grass, sand and snow alike.
  context.fillStyle = 'rgb(15 14 14 / 0.34)'
  context.fillRect(view.x, view.y, side, side)
  drawGrid(context, width, height)

  if (props.area) {
    const { x, z, radius } = props.area
    context.beginPath()
    context.arc(toX(x), toY(z), Math.max(3, radius * pixelsPerMetre()), 0, Math.PI * 2)
    context.fillStyle = 'rgb(255 255 255 / 0.1)'
    context.fill()
    context.strokeStyle = 'rgb(255 255 255 / 0.8)'
    context.lineWidth = 1.5
    context.stroke()
  }

  const radius = Math.min(6, (props.places.length > 1500 ? 2.2 : 3.4) + view.zoom * 0.18)
  const reach = radius + 1.5
  for (const place of props.places) {
    const [x, y] = [toX(place.position[0]), toY(place.position[2])]
    if (x < -reach || y < -reach || x > width + reach || y > height + reach) continue
    context.drawImage(sprite(props.colorOf(place), radius, ratio), x - reach, y - reach, reach * 2, reach * 2)
  }

  // Over the dots, which gather at monuments.
  context.font = `560 12px ${font}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = 'rgb(255 255 255 / 0.85)'
  context.strokeStyle = 'rgb(15 14 14 / 0.8)'
  context.lineWidth = 3
  context.lineJoin = 'round'
  for (const { label, x, y } of map.value!.info.monuments) {
    const at = [label.replace(/\s+/g, ' '), view.x + x * side, view.y + (1 - y) * side] as const
    context.strokeText(...at)
    context.fillText(...at)
  }

  for (const [place, isSelected] of [[labeled.value, false], [props.selected, true]] as const) {
    if (!place) continue
    const [x, y] = [toX(place.position[0]), toY(place.position[2])]
    context.drawImage(sprite(props.colorOf(place), 6, ratio), x - 7.5, y - 7.5, 15, 15)
    context.beginPath()
    context.arc(x, y, isSelected ? 12 : 9.5, 0, Math.PI * 2)
    context.strokeStyle = '#fff'
    context.lineWidth = isSelected ? 2.5 : 1.5
    context.stroke()
  }

  if (props.selected && props.target) {
    const from = [toX(props.selected.position[0]), toY(props.selected.position[2])] as const
    const to = [toX(props.target[0]), toY(props.target[2])] as const
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])
    context.setLineDash([6, 5])
    context.beginPath()
    if (length > 24) {
      // From one ring to the other.
      const [x, y] = [((to[0] - from[0]) / length) * 12, ((to[1] - from[1]) / length) * 12]
      context.moveTo(from[0] + x, from[1] + y)
      context.lineTo(to[0] - x, to[1] - y)
    }
    context.moveTo(to[0] + 12, to[1])
    context.arc(to[0], to[1], 12, 0, Math.PI * 2)
    context.strokeStyle = '#fff'
    context.lineWidth = 2
    context.stroke()
    context.setLineDash([])
    context.globalAlpha = 0.75
    context.drawImage(sprite(props.colorOf(props.selected), 6, ratio), to[0] - 7.5, to[1] - 7.5, 15, 15)
    context.globalAlpha = 1
  }
}

let frame = 0
function redraw() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(draw)
}
watch([() => ({ ...view }), size, image, world, labeled, () => [props.places, props.selected, props.target, props.area && { ...props.area }, props.colorOf]], redraw)

let resizes: ResizeObserver | undefined
/** Told once the map stands still. */
let settling: ReturnType<typeof setTimeout> | undefined
watch([() => ({ ...view }), size, world], () => {
  clearTimeout(settling)
  settling = setTimeout(() => {
    if (!box.value || !world.value || !size.value) return
    const { clientWidth, clientHeight } = box.value
    const at = (pixels: number, from: number) => ((pixels - from) / (size.value * view.zoom) - 0.5) * world.value
    emit('view', view.zoom === 1 ? null : { west: at(0, view.x), east: at(clientWidth, view.x), north: -at(0, view.y), south: -at(clientHeight, view.y) })
  }, 120)
})

onMounted(() => {
  void load()
  font = getComputedStyle(box.value!).fontFamily
  resizes = new ResizeObserver(redraw)
  resizes.observe(box.value!)
  redraw()
})
onUnmounted(() => {
  resizes?.disconnect()
  cancelAnimationFrame(frame)
  clearTimeout(settling)
})
</script>

<template>
  <div class="map">
    <div
      ref="box"
      class="view"
      :class="{ placing: isPlacing, pointing: !!pointed }"
      tabindex="0"
      role="group"
      aria-label="Map of the listed entities. Arrow keys move it, plus and minus zoom. The list next to it has the same entities."
      v-on="handlers"
      @dblclick="zoom(2, $event.clientX, $event.clientY)"
      @pointermove="point"
      @pointerleave="leave"
    >
      <canvas ref="canvas" aria-hidden="true" />
      <Notice v-if="problem" title="The map didn’t arrive" text="Carbon draws it once the server has started. Try again in a minute."><button type="button" class="button" @click="load">Try again</button></Notice>
      <Notice v-else-if="!map" title="Loading the map" is-loading />
      <p v-if="label" class="label" :style="{ transform: `translate(${label.x}px, ${label.y}px)` }">
        <span
          ><b>{{ label.title }}</b
          >{{ label.text }}</span
        >
      </p>
    </div>
    <div v-if="map" class="zoom">
      <button v-if="view.zoom > 1" type="button" class="button small" @click="reset">Whole map</button>
      <button type="button" class="button small" aria-label="Zoom in" title="Zoom in" :disabled="view.zoom >= MAX_ZOOM" @click="zoom(1.6)"><Plus :size="15" /></button>
      <button type="button" class="button small" aria-label="Zoom out" title="Zoom out" :disabled="view.zoom <= 1" @click="zoom(1 / 1.6)"><Minus :size="15" /></button>
    </div>
    <div class="over"><slot /></div>
  </div>
</template>

<style scoped>
.map {
  position: relative;
  min-width: 0;
  min-height: 0;
  background: var(--bg-sunken);
}

.view {
  position: absolute;
  inset: 0;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.view:active {
  cursor: grabbing;
}

.view.pointing {
  cursor: pointer;
}

.view.placing {
  cursor: crosshair;
}

.view:focus-visible {
  outline-offset: -2px;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.label {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}

.label span {
  position: absolute;
  bottom: 16px;
  display: grid;
  padding: 5px 9px;
  border-radius: var(--radius);
  background: rgb(15 14 14 / 0.9);
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.4;
  white-space: nowrap;
  transform: translateX(-50%);
}

.label b {
  color: var(--text);
  font-size: 13.5px;
  font-weight: 600;
}

.zoom {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  gap: 6px;
}

.zoom .button {
  padding: 0 9px;
}

.over {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  pointer-events: none;
}

.over > :deep(*) {
  pointer-events: auto;
}
</style>
