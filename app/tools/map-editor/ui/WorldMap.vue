<script setup lang="ts">
import { Grid2x2, LocateFixed, Map as MapIcon, Maximize2, Route, SquareDashed, X } from '@lucide/vue'
import { computed, inject, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'
import { gridOf, gridSquare } from '../../control-panel/map3d/world/places'
import { namedPlaces, placesOf } from '../../control-panel/map-labels'
import { useMapView } from '../../control-panel/use-map-view'
import { editorKey } from '../editor'
import type { Vec3 } from '../format/world-file'
import { namedOn } from '../model/named'
import { routeKind, type RouteKind } from '../model/routes'
import { mapPictureOf, OPEN_SEA } from '../terrain/map-picture'

/** The whole map from above, like the one players open with M. */
const props = defineProps<{ whereabouts: () => { x: number; z: number; heading: number } | null; isSea: (x: number, z: number) => boolean }>()
const emit = defineEmits<{ close: []; go: [at: Vec3] }>()

const editor = inject(editorKey)!
const document = computed(() => editor.document.value!)
const root = useTemplateRef('root')
const canvas = useTemplateRef('canvas')
const { size, view, zoom, focus, reset, handlers } = useMapView(root, { maxZoom: 24, onTap: go })

const KEY = 'map-editor-world-map'
const SHOWN = { squares: true, names: true, paths: true, selected: true }
function load() {
  try {
    return { ...SHOWN, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as typeof SHOWN
  } catch {
    return { ...SHOWN }
  }
}
const shown = reactive(load())
watch(shown, () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(shown))
  } catch {
    // Then it is only for now.
  }
})
const TOGGLES = [
  { id: 'squares', name: 'Map squares', icon: Grid2x2 },
  { id: 'names', name: 'Names of places', icon: MapIcon },
  { id: 'paths', name: 'Roads and rails', icon: Route },
  { id: 'selected', name: 'What is selected', icon: SquareDashed },
] as const

// ---------- Between the world and the screen ----------

const toX = (x: number) => view.x + (x / document.value.size + 0.5) * size.value * view.zoom
const toY = (z: number) => view.y + (0.5 - z / document.value.size) * size.value * view.zoom

function worldAt(event: PointerEvent): Vec3 | null {
  const { left, top } = root.value!.getBoundingClientRect()
  const side = size.value * view.zoom
  const [x, z] = [(event.clientX - left - view.x) / side - 0.5, 0.5 - (event.clientY - top - view.y) / side]
  if (Math.abs(x) > 0.5 || Math.abs(z) > 0.5) return null
  const { size: wide } = document.value
  return [x * wide, document.value.heightAt(x * wide, z * wide), z * wide]
}

function go(event: PointerEvent) {
  const at = worldAt(event)
  if (at) emit('go', at)
}

const pointed = ref('')
function point(event: PointerEvent) {
  const at = event.pointerType === 'touch' ? null : worldAt(event)
  pointed.value = at ? `${gridSquare(at, document.value.size)}, ${Math.round(at[1])} m high` : ''
}

function findMe() {
  const me = props.whereabouts()
  if (me) focus(me.x / document.value.size + 0.5, 0.5 - me.z / document.value.size, Math.max(4, view.zoom))
}

// ---------- Drawing ----------

const SHADE = 'rgb(10 12 10 / 0.2)'
/** Metres wide, but never thinner on the screen than the pixels. */
const LINES: Partial<Record<RouteKind, { color: string; least: number }>> = {
  trail: { color: '#7d6447', least: 0.9 },
  rail: { color: '#2b2925', least: 1 },
  road: { color: '#45433f', least: 1.6 },
  ring: { color: '#3d3c39', least: 2.4 },
}

/** Without the game's files nobody knows which monument it is, and it stays a dot. */
const NAMELESS = '?'

/** Worked out again only when something was placed or taken away. */
const places = computed(() => {
  void document.value.revision.value
  const { size: wide } = document.value
  return placesOf(namedOn(document.value, editor.prefabs).map(({ label, position }) => ({ label: label === 'Monument' ? NAMELESS : label, x: position[0] / wide + 0.5, y: position[2] / wide + 0.5 })), font.value)
})
const font = ref('sans-serif')
const named = computed(() => namedPlaces(places.value, size.value * view.zoom))

/** The lines at a size of one, once for every kind. */
const paths = computed(() => {
  void document.value.revision.value
  const { size: wide } = document.value
  const lines = new Map<RouteKind, { line: Path2D; width: number }>()
  for (const path of document.value.paths.values()) {
    const kind = routeKind(path)
    if (!LINES[kind] || path.nodes.length < 2) continue
    let known = lines.get(kind)
    if (!known) lines.set(kind, (known = { line: new Path2D(), width: path.width / wide }))
    path.nodes.forEach(([x, , z], i) => known.line[i ? 'lineTo' : 'moveTo'](x / wide + 0.5, 0.5 - z / wide))
  }
  return (Object.keys(LINES) as RouteKind[]).flatMap((kind) => (lines.has(kind) ? [{ ...LINES[kind]!, ...lines.get(kind)! }] : []))
})

function drawSquares(context: CanvasRenderingContext2D, width: number, height: number) {
  const { size: wide } = document.value
  const { across, square } = gridOf(wide)
  const step = (square / wide) * size.value * view.zoom
  if (across < 1 || step < 8) return
  const side = step * across
  context.strokeStyle = 'rgb(0 0 0 / 0.16)'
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
  if (step < 26) return
  context.font = `600 ${Math.min(14, 7 + step / 14)}px ${font.value}`
  context.textAlign = 'left'
  context.textBaseline = 'top'
  context.fillStyle = `rgb(0 0 0 / ${step < 44 ? 0.34 : 0.5})`
  for (let column = 0; column < across; column++) {
    const x = view.x + column * step
    if (x < -step || x > width) continue
    for (let row = 0; row < across; row++) {
      const y = view.y + row * step
      if (y > -step && y < height) context.fillText(gridSquare([(column + 0.5) * square - wide / 2, 0, wide / 2 - (row + 0.5) * square], wide), x + 3, y + 3)
    }
  }
}

function drawNames(context: CanvasRenderingContext2D, side: number) {
  context.font = `italic 700 13px ${font.value}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineJoin = 'round'
  context.lineWidth = 3
  for (const place of places.value) {
    const [x, y] = [view.x + place.x * side, view.y + (1 - place.y) * side]
    if (named.value.has(place.id)) {
      context.strokeStyle = 'rgb(232 226 210 / 0.55)'
      context.strokeText(place.name.toUpperCase(), x, y)
      context.fillStyle = '#14130f'
      context.fillText(place.name.toUpperCase(), x, y)
    } else {
      context.fillStyle = place.color ?? '#14130f'
      context.fillRect(x - 2, y - 2, 4, 4)
    }
  }
}

/** More than this only make a blot. */
const MOST_DOTS = 5000
function drawSelected(context: CanvasRenderingContext2D) {
  context.fillStyle = '#c4ff5e'
  context.strokeStyle = '#14130f'
  context.lineWidth = 1
  for (const { position } of editor.selected.value.slice(0, MOST_DOTS)) {
    const [x, y] = [Math.round(toX(position[0])), Math.round(toY(position[2]))]
    context.fillRect(x - 3, y - 3, 6, 6)
    context.strokeRect(x - 3.5, y - 3.5, 7, 7)
  }
}

function drawMe(context: CanvasRenderingContext2D, { x, z, heading }: { x: number; z: number; heading: number }) {
  context.save()
  context.translate(toX(x), toY(z))
  context.rotate(heading)
  context.beginPath()
  context.moveTo(0, -11)
  context.lineTo(8, 8)
  context.lineTo(0, 4)
  context.lineTo(-8, 8)
  context.closePath()
  context.fillStyle = '#c4ff5e'
  context.fill()
  context.lineWidth = 1.5
  context.strokeStyle = '#14130f'
  context.stroke()
  context.restore()
}

function draw(me: ReturnType<typeof props.whereabouts>) {
  const context = canvas.value?.getContext('2d')
  if (!context || !root.value) return
  const { clientWidth: width, clientHeight: height } = root.value
  const ratio = Math.min(devicePixelRatio, 2)
  const [wide, high] = [Math.round(width * ratio), Math.round(height * ratio)]
  if (canvas.value!.width !== wide || canvas.value!.height !== high) Object.assign(canvas.value!, { width: wide, height: high })
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.fillStyle = OPEN_SEA
  context.fillRect(0, 0, width, height)
  context.fillStyle = SHADE
  context.fillRect(0, 0, width, height)
  const side = size.value * view.zoom
  context.imageSmoothingQuality = 'high'
  context.drawImage(mapPictureOf(document.value).canvas, view.x, view.y, side, side)
  // As dark as the game has it, so what lies on it stands out from snow too.
  context.fillStyle = SHADE
  context.fillRect(view.x, view.y, side, side)
  if (shown.paths) {
    context.save()
    context.translate(view.x, view.y)
    context.scale(side, side)
    context.lineJoin = context.lineCap = 'round'
    for (const { line, color, width: own, least } of paths.value) {
      context.strokeStyle = color
      context.lineWidth = Math.max(own, least / side)
      context.stroke(line)
    }
    context.restore()
  }
  if (shown.squares) drawSquares(context, width, height)
  if (shown.names) drawNames(context, side)
  if (shown.selected) drawSelected(context)
  if (me) drawMe(context, me)
}

let isDirty = true
let last = ''
let frame = 0
/** Only when something is another than in the frame before. */
function tick() {
  frame = requestAnimationFrame(tick)
  const me = props.whereabouts()
  const now = me ? `${me.x.toFixed(1)} ${me.z.toFixed(1)} ${me.heading.toFixed(2)}` : ''
  if (!isDirty && now === last) return
  isDirty = false
  last = now
  draw(me)
}

watch([view, size, shown, places, paths, editor.selected, font], () => (isDirty = true))
onMounted(() => {
  font.value = getComputedStyle(root.value!).fontFamily
  root.value!.focus()
  void mapPictureOf(document.value).update(props.isSea, () => (isDirty = true))
  tick()
})
onBeforeUnmount(() => cancelAnimationFrame(frame))

/** Keys go through the page, which has them first. */
defineExpose({ press: (event: KeyboardEvent) => handlers.keydown(event) })
</script>

<template>
  <section ref="root" class="world-map" tabindex="-1" aria-label="The whole map. Click a place to go there" v-on="handlers" @pointermove="point" @pointerleave="pointed = ''" @contextmenu.prevent>
    <canvas ref="canvas" />
    <div class="rail">
      <button type="button" title="Close (M)" aria-label="Close" @click="emit('close')"><X :size="20" /></button>
      <button v-for="x in TOGGLES" :key="x.id" type="button" :title="x.name" :aria-label="x.name" :aria-pressed="shown[x.id]" @click="shown[x.id] = !shown[x.id]"><component :is="x.icon" :size="20" /></button>
      <button type="button" class="me" title="Where you are" aria-label="Where you are" @click="findMe"><LocateFixed :size="20" /></button>
      <button type="button" title="The whole map" aria-label="The whole map" @click="reset"><Maximize2 :size="20" /></button>
    </div>
    <p>{{ pointed || document.name.value }} <span>Click to go there. Wheel to zoom, drag to move</span></p>
  </section>
</template>

<style scoped>
.world-map {
  position: absolute;
  z-index: 88;
  inset: 0;
  overflow: hidden;
  background: #0b3a49;
  outline: none;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.rail {
  position: absolute;
  top: 50%;
  right: 14px;
  display: grid;
  gap: 4px;
  padding: 5px;
  background: rgb(14 15 12 / 0.92);
  cursor: default;
  transform: translateY(-50%);
}

.rail button {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  background: #4b4b45;
  color: #b9b8ae;
}

.rail button:hover {
  background: #5d5d56;
  color: #fff;
}

.rail button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: -2px;
}

.rail button[aria-pressed='true'] {
  background: #6d8c2f;
  color: #d3f56f;
}

.rail .me {
  margin-top: 8px;
}

p {
  position: absolute;
  bottom: 0;
  left: 0;
  margin: 0;
  padding: 5px 11px;
  background: rgb(14 15 12 / 0.86);
  color: var(--text);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

p span {
  margin-left: 10px;
  color: var(--faint);
}

@media (max-width: 719px) {
  p span {
    display: none;
  }
}
</style>
