<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { CONTINENTS } from '../tools/server-browser/servers'
import { landDots, toPoint } from './land'
import type { Place } from './places.worker'

/** Where the globe turns to for a region, as [longitude, latitude]. */
const VIEWS: Record<string, [number, number]> = {
  EU: [14, 46],
  NA: [-96, 36],
  SA: [-58, -16],
  AS: [100, 32],
  OC: [140, -26],
  AF: [20, 4],
}

const canvas = useTemplateRef('canvas')
const places = shallowRef<Place[]>([])
const hasFailed = ref(false)
const region = ref('')
const pointed = shallowRef<Place | null>(null)
const isDragging = ref(false)

const sum = (list: Place[], key: 'servers' | 'players') => list.reduce((total, place) => total + place[key], 0)
const total = computed(() => ({ servers: sum(places.value, 'servers'), players: sum(places.value, 'players') }))
const regions = computed(() =>
  Object.entries(CONTINENTS)
    .map(([code, name]) => ({ code, name, servers: sum(places.value.filter((x) => x.continent === code), 'servers') }))
    .filter((x) => x.servers)
    .sort((a, b) => b.servers - a.servers)
)
const link = computed(() => `/tools/server-browser/${region.value && `?region=${region.value}`}`)

const count = (n: number, word: string) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`
const countries = new Intl.DisplayNames(['en'], { type: 'region' })
function countryName(code: string) {
  try {
    return countries.of(code) ?? code
  } catch {
    return code
  }
}

/* ---------- Drawing ---------- */

const RADIANS = Math.PI / 180
/** Degrees in a second */
const SPIN = 4
/** Radius of the globe as a part of the canvas. The rest is room for the satellites. */
const BALL = 0.41
/** How far a satellite's trail reaches back, in degrees */
const TRAIL = 42

/** Height is from the middle of the globe, in its radius. Angles are in degrees, speed in degrees in a second. */
const SATELLITES = [
  { height: 1.1, tilt: 52, node: 20, start: 40, speed: 9 },
  { height: 1.18, tilt: -28, node: 110, start: 200, speed: 6.5 },
  { height: 1.14, tilt: 82, node: 65, start: 300, speed: 7.5 },
  { height: 1.18, tilt: 14, node: 0, start: 120, speed: -5.5 },
]

let land = new Float32Array()
let spots: { place: Place; point: [number, number, number]; x: number; y: number; isFront: boolean }[] = []
let lon = -30
let lat = 28
let goal: [number, number] | null = null
let size = 0
let request = 0
let last = 0
/** Seconds the satellites have been flying */
let flown = 0
let isOnScreen = false
let isCalm = false
let colors = { land: '', ember: '', text: '' }

function wake() {
  if (!request && isOnScreen) request = requestAnimationFrame(frame)
}

function frame(time: number) {
  request = 0
  // After a pause the first step would be a jump.
  const seconds = Math.min((time - last) / 1000, 0.05)
  last = time

  flown += isCalm ? 0 : seconds
  if (goal) {
    const east = ((goal[0] - lon + 540) % 360) - 180
    const north = goal[1] - lat
    const step = isCalm ? 1 : 1 - Math.exp(-seconds * 5)
    lon += east * step
    lat += north * step
    if (isCalm || Math.abs(east) + Math.abs(north) < 0.05) goal = null
  } else if (!isCalm && !region.value && !pointed.value && !isDragging.value) {
    lon += SPIN * seconds
  }
  lon = ((lon + 540) % 360) - 180
  draw()
  if (!isCalm) wake()
}

function draw() {
  const context = canvas.value?.getContext('2d')
  if (!context || !size) return
  const scale = canvas.value!.width / size
  const middle = size / 2
  const radius = size * BALL
  const [sinLon, cosLon, sinLat, cosLat] = [Math.sin(lon * RADIANS), Math.cos(lon * RADIANS), Math.sin(lat * RADIANS), Math.cos(lat * RADIANS)]
  /** To the right, up and towards the reader */
  const turn = (x: number, y: number, z: number) => {
    const near = x * sinLon + z * cosLon
    return [x * cosLon - z * sinLon, y * cosLat - near * sinLat, y * sinLat + near * cosLat]
  }

  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.clearRect(0, 0, size, size)

  const ball = context.createRadialGradient(middle - radius * 0.4, middle - radius * 0.5, 0, middle, middle, radius)
  ball.addColorStop(0, 'rgb(48 44 41 / 0.92)')
  ball.addColorStop(1, 'rgb(17 16 15 / 0.92)')
  context.fillStyle = ball
  context.beginPath()
  context.arc(middle, middle, radius, 0, Math.PI * 2)
  context.fill()

  const dot = Math.max(1.3, size / 270)
  context.fillStyle = colors.land
  for (let i = 0; i < land.length; i += 3) {
    const [x, y, z] = turn(land[i], land[i + 1], land[i + 2])
    if (z < 0.02) continue
    context.globalAlpha = 0.16 + z * 0.5
    context.fillRect(middle + x * radius - dot / 2, middle - y * radius - dot / 2, dot, dot)
  }

  for (const spot of spots) {
    const [x, y, z] = turn(...spot.point)
    spot.isFront = z > 0.05
    if (!spot.isFront) continue
    spot.x = middle + x * radius
    spot.y = middle - y * radius
    const { place } = spot
    const isPointed = place === pointed.value
    const isDim = region.value !== '' && place.continent !== region.value
    const fade = Math.min(1, z * 4) * (isDim ? 0.25 : 1)
    const own = (1.2 + Math.sqrt(place.servers) * 0.42) * (size / 480)
    if (place.players) {
      context.globalAlpha = fade * 0.2
      context.fillStyle = colors.ember
      context.beginPath()
      context.arc(spot.x, spot.y, own + Math.sqrt(place.players) * 0.55 * (size / 480), 0, Math.PI * 2)
      context.fill()
    }
    context.globalAlpha = fade
    context.fillStyle = isPointed ? colors.text : colors.ember
    context.beginPath()
    context.arc(spot.x, spot.y, own, 0, Math.PI * 2)
    context.fill()
  }

  for (const satellite of SATELLITES) drawSatellite(context, satellite, middle, radius, turn)
  context.globalAlpha = 1
}

function drawSatellite(
  context: CanvasRenderingContext2D,
  { height, tilt, node, start, speed }: (typeof SATELLITES)[number],
  middle: number,
  radius: number,
  turn: (x: number, y: number, z: number) => number[]
) {
  const [sinTilt, cosTilt, sinNode, cosNode] = [Math.sin(tilt * RADIANS), Math.cos(tilt * RADIANS), Math.sin(node * RADIANS), Math.cos(node * RADIANS)]
  const at = (degrees: number) => {
    const [along, across] = [Math.cos(degrees * RADIANS) * height, Math.sin(degrees * RADIANS) * height]
    const [x, y, z] = turn(along * cosNode - across * cosTilt * sinNode, across * sinTilt, along * sinNode + across * cosTilt * cosNode)
    return { x: middle + x * radius, y: middle - y * radius, isHidden: z < 0 && Math.hypot(x, y) < 1, light: z < 0 ? 0.45 : 1 }
  }

  const angle = start + flown * speed
  const step = -Math.sign(speed) * 2
  const here = at(angle)
  context.strokeStyle = context.fillStyle = colors.text
  context.lineWidth = Math.max(1, size / 480)
  let before = here
  for (let back = 2; back <= TRAIL; back += 2) {
    const next = at(angle + (step * back) / 2)
    if (!before.isHidden && !next.isHidden) {
      context.globalAlpha = 0.4 * (1 - back / TRAIL) * next.light
      context.beginPath()
      context.moveTo(before.x, before.y)
      context.lineTo(next.x, next.y)
      context.stroke()
    }
    before = next
  }
  if (here.isHidden) return

  // A body with a solar panel on each side, across the way it flies.
  const ahead = at(angle - step)
  const unit = Math.max(0.85, size / 480)
  context.save()
  context.translate(here.x, here.y)
  context.rotate(Math.atan2(ahead.y - here.y, ahead.x - here.x))
  context.globalAlpha = here.light
  context.fillRect(-2 * unit, -1.5 * unit, 4 * unit, 3 * unit)
  context.fillRect(-0.4 * unit, -3 * unit, 0.8 * unit, 6 * unit)
  context.fillStyle = colors.land
  context.fillRect(-1.5 * unit, -7.5 * unit, 3 * unit, 5 * unit)
  context.fillRect(-1.5 * unit, 2.5 * unit, 3 * unit, 5 * unit)
  context.restore()
}

/* ---------- Pointer ---------- */

let from: { x: number; y: number; lon: number; lat: number } | null = null

function press(event: PointerEvent) {
  if (event.button) return
  from = { x: event.clientX, y: event.clientY, lon, lat }
  goal = null
  canvas.value!.setPointerCapture(event.pointerId)
  point(event)
}

function move(event: PointerEvent) {
  if (!from) return point(event)
  const [x, y] = [event.clientX - from.x, event.clientY - from.y]
  if (!isDragging.value && Math.hypot(x, y) < 5) return
  isDragging.value = true
  pointed.value = null
  const degrees = 1 / (size * BALL * RADIANS)
  lon = from.lon - x * degrees
  lat = Math.max(-70, Math.min(70, from.lat + y * degrees))
  wake()
}

function release() {
  from = null
  isDragging.value = false
  wake()
}

function leave() {
  if (!from) pointed.value = null
}

function point(event: PointerEvent) {
  const box = canvas.value!.getBoundingClientRect()
  const [x, y] = [event.clientX - box.left, event.clientY - box.top]
  let closest = event.pointerType === 'touch' ? 26 : 16
  let found: Place | null = null
  for (const spot of spots) {
    const distance = spot.isFront ? Math.hypot(spot.x - x, spot.y - y) : Infinity
    if (distance < closest) [closest, found] = [distance, spot.place]
  }
  pointed.value = found
}

function pick(code: string) {
  region.value = region.value === code ? '' : code
  pointed.value = null
  goal = region.value ? VIEWS[code] : null
  wake()
}

watch(pointed, wake)

/* ---------- Start and end ---------- */

let worker: Worker | undefined
let sizes: ResizeObserver | undefined
let screen: IntersectionObserver | undefined
let waiting: ReturnType<typeof setTimeout> | undefined

function load() {
  worker = new Worker(new URL('./places.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Place[] | null>) => {
    worker?.terminate()
    if (!data?.length) return void (hasFailed.value = true)
    // The big ones go first, so the small ones stay visible on top of them.
    places.value = data.sort((a, b) => b.servers - a.servers)
    spots = places.value.map((place) => ({ place, point: toPoint(place.lon, place.lat), x: 0, y: 0, isFront: false }))
    wake()
  }
  worker.onerror = () => (hasFailed.value = true)
}

onMounted(() => {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string) => style.getPropertyValue(name).trim()
  colors = { land: color('--muted'), ember: color('--ember'), text: color('--text') }
  isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches
  land = landDots()

  sizes = new ResizeObserver(([entry]) => {
    size = entry.contentRect.width
    canvas.value!.width = canvas.value!.height = Math.round(size * Math.min(devicePixelRatio, 2))
    draw()
  })
  sizes.observe(canvas.value!)
  screen = new IntersectionObserver(([entry]) => {
    isOnScreen = entry.isIntersecting
    wake()
  })
  screen.observe(canvas.value!)

  // The list is about half a megabyte, so the page itself goes first.
  waiting = setTimeout(load, 600)
})

onBeforeUnmount(() => {
  clearTimeout(waiting)
  cancelAnimationFrame(request)
  isOnScreen = false
  worker?.terminate()
  sizes?.disconnect()
  screen?.disconnect()
})
</script>

<template>
  <div class="globe">
    <canvas
      ref="canvas"
      :class="{ dragging: isDragging }"
      role="img"
      aria-label="A globe with a dot everywhere a server runs Carbon"
      @pointerdown="press"
      @pointermove="move"
      @pointerup="release"
      @pointercancel="release"
      @pointerleave="leave"
    />
    <div class="facts">
      <p v-if="pointed" class="now">
        <strong>{{ countryName(pointed.country) }}</strong>
        <span>{{ count(pointed.servers, 'server') }} around here, {{ count(pointed.players, 'player') }} online</span>
      </p>
      <p v-else-if="places.length" class="now">
        <strong>{{ count(total.servers, 'server') }}</strong>
        <span>running Carbon right now, with {{ count(total.players, 'player') }} online</span>
      </p>
      <p v-else class="now quiet">{{ hasFailed ? 'The live server list can’t be reached right now.' : 'Finding the servers that run Carbon…' }}</p>
      <div v-if="regions.length" class="regions" role="group" aria-label="Turn the globe to a region">
        <button v-for="x in regions" :key="x.code" type="button" :aria-pressed="region === x.code" @click="pick(x.code)">
          {{ x.name }} <span>{{ x.servers.toLocaleString('en') }}</span>
        </button>
      </div>
      <a class="browse" :href="link">Find a server to play on <ArrowRight :size="15" /></a>
    </div>
  </div>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  max-width: 540px;
  aspect-ratio: 1;
  margin: 0 auto;
  cursor: grab;
  /* A swipe up or down still scrolls the page. */
  touch-action: pan-y;
}

canvas.dragging {
  cursor: grabbing;
}

.facts {
  display: grid;
  justify-items: center;
  /* Room for the numbers and two rows of regions, so nothing moves once they are in. */
  min-height: 164px;
  align-content: start;
  text-align: center;
}

.now {
  min-height: 56px;
}

.now strong {
  display: block;
  font-size: 22px;
  font-stretch: 112%;
  font-weight: 680;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
}

.now span,
.quiet {
  color: var(--muted);
  font-size: 15px;
}

.regions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 2px;
  margin-top: 8px;
}

.regions button {
  padding: 4px 10px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 14px;
}

.regions span {
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

.regions button:hover {
  background: var(--surface);
  color: var(--text);
}

.regions button[aria-pressed='true'] {
  background: var(--ember-tint);
  color: var(--ember);
}

.browse {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  color: var(--muted);
  font-size: 14px;
}

.browse:hover {
  color: var(--ember);
}
</style>
