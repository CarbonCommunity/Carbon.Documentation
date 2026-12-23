<script setup lang="ts">
import { Cat, CloudRain, PartyPopper, Play, Volume2, VolumeX, Waves } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { advance, type Body } from '@/cat/bodies'
import { boing, closeSound, meow, pauseSound, purr, setMuted, startMusic, stopMusic } from '@/cat/sound'

/** A cat on a beach that can be petted. Everything else on this page is there because it is a cat page. */
const KEY = 'carbon:cat'
const MOST_CATS = 45

/** How much of the picture the cat takes up is different for each. */
const KINDS = [
  { src: '/cats/loaf.gif', ratio: 145 / 200, radius: 0.36 },
  { src: '/cats/spin.gif', ratio: 1, radius: 0.3 },
  { src: '/cats/tumble.gif', ratio: 1, radius: 0.27 },
]

const RANKS = [
  { pets: 0, name: 'Stranger' },
  { pets: 5, name: 'Tolerated' },
  { pets: 15, name: 'Useful human' },
  { pets: 30, name: 'Friend' },
  { pets: 60, name: 'Best friend' },
  { pets: 100, name: 'Property of the cat' },
]

const THOUGHTS = [
  'The sea reloads every few seconds. No restart needed.',
  'I have loaded 214 plugins. None of them is fish.',
  'Somebody wiped the beach again.',
  'I am not lost. I am in creative mode.',
  'c.grant user cat fish.unlimited',
  'I don’t have bugs. I had them for lunch.',
  'I push things off tables in production.',
  'If you type meow, I will know.',
  'OnCatPet returned true.',
  'You should be writing a plugin. Stay, though.',
  'I sit here. That is the whole feature.',
]
const NOISES = ['prrr', 'mrrp', 'purr', 'mew', 'prrrt', '♥', '♥', '♥']

const stage = ref<HTMLElement>()
const pets = ref(0)
const isMuted = ref(false)
const isParty = ref(false)
/** The system asks for less movement. A button on the page can still let everything move. */
const isStill = ref(false)
const isMoving = ref(false)
const thought = ref('')
const nudge = ref(0)
const bodies = shallowRef<Body[]>([])
const floats = ref<{ id: number; text: string; x: number; drift: number }[]>([])
const sources = ref(KINDS.map((x) => x.src))
const danceSource = ref('/cats/dance.gif')

const rank = computed(() => RANKS.findLast((x) => pets.value >= x.pets)!)
const nextRank = computed(() => RANKS.find((x) => pets.value < x.pets))
const petsText = computed(() => (pets.value === 1 ? '1 pet' : `${pets.value.toLocaleString('en-US')} pets`))

let nextId = 0
let frame = 0
let before = 0
let typed = ''
let thinking = 0
let lastThought = -1
let lastBoing = 0
const rain = new Set<number>()

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ pets: pets.value, isMuted: isMuted.value }))
  } catch {
    // Private windows can refuse storage. The cat then forgets.
  }
}

// ---------- The cat ----------
function think() {
  window.clearTimeout(thinking)
  if (thought.value) {
    thought.value = ''
    thinking = window.setTimeout(think, 5000)
    return
  }
  let pick = Math.floor(Math.random() * (THOUGHTS.length - 1))
  if (pick >= lastThought && lastThought >= 0) pick++
  lastThought = pick
  thought.value = THOUGHTS[pick]!
  thinking = window.setTimeout(think, 6500)
}

function say(text: string) {
  window.clearTimeout(thinking)
  thought.value = text
  thinking = window.setTimeout(think, 4500)
}

function pet() {
  const old = rank.value
  pets.value++
  nudge.value++
  save()
  for (let i = 0; i < 3; i++) {
    floats.value.push({ id: nextId++, text: NOISES[Math.floor(Math.random() * NOISES.length)]!, x: Math.random() * 100, drift: Math.random() * 80 - 40 })
  }
  if (pets.value % 4 === 1) meow()
  else purr()
  if (rank.value === old) return
  say(`You are now: ${rank.value.name}.`)
  makeItRain(6 + RANKS.indexOf(rank.value) * 3)
}

// ---------- The other cats ----------
function drop(x?: number, y?: number) {
  const { clientWidth: width } = stage.value!
  const kind = Math.floor(Math.random() * KINDS.length)
  const size = (width < 600 ? 80 : 110) + Math.random() * (width < 600 ? 60 : 110)
  const radius = size * KINDS[kind]!.radius
  // The oldest one makes room.
  if (bodies.value.length >= MOST_CATS) bodies.value.splice(bodies.value.findIndex((body) => !body.isHeld), 1)
  bodies.value.push({
    id: nextId++,
    kind,
    x: x ?? radius + Math.random() * (width - 2 * radius),
    y: y ?? -radius,
    vx: Math.random() * 500 - 250,
    vy: y === undefined ? 0 : -350,
    size,
    radius,
    angle: 0,
    spin: Math.random() * 6 - 3,
    squash: 1,
    isHeld: false,
  })
  run()
}

function dropOne() {
  meow()
  drop()
}

function makeItRain(count = 20) {
  for (let i = 0; i < count; i++) {
    const timer = window.setTimeout(() => {
      rain.delete(timer)
      drop()
    }, i * 90)
    rain.add(timer)
  }
}

function rainCats() {
  meow()
  makeItRain()
}

function stopRain() {
  rain.forEach((timer) => window.clearTimeout(timer))
  rain.clear()
}

function washAway() {
  stopRain()
  bodies.value = []
  say('The tide took them. They are fine.')
}

function run() {
  if (frame) return
  before = performance.now()
  frame = requestAnimationFrame(tick)
}

function tick(now: number) {
  frame = 0
  if (!stage.value || !bodies.value.length) return triggerRef(bodies)
  const { clientWidth: width, clientHeight: height } = stage.value
  advance(bodies.value, Math.min((now - before) / 1000, 0.05), { width, height, onLand })
  before = now
  triggerRef(bodies)
  frame = requestAnimationFrame(tick)
}

function onLand(body: Body, force: number) {
  const now = performance.now()
  if (now - lastBoing < 45) return
  lastBoing = now
  boing(body.size, force)
}

const styleOf = ({ x, y, size, kind, angle, squash }: Body) => {
  const height = size * KINDS[kind]!.ratio
  return {
    width: `${size}px`,
    height: `${height}px`,
    transform: `translate(${x - size / 2}px, ${y - height / 2}px) scale(${2 - squash}, ${squash}) rotate(${angle}rad)`,
  }
}

function pointIn(event: PointerEvent) {
  const box = stage.value!.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function dropHere(event: PointerEvent) {
  if (event.button) return
  const { x, y } = pointIn(event)
  meow()
  drop(x, y)
}

let hold: { body: Body; dx: number; dy: number; at: number } | undefined

function grab(event: PointerEvent, body: Body) {
  if (event.button || hold) return
  const { x, y } = pointIn(event)
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  Object.assign(body, { isHeld: true, vx: 0, vy: 0, spin: 0, squash: 0.8 })
  hold = { body, dx: body.x - x, dy: body.y - y, at: event.timeStamp }
  meow()
}

function drag(event: PointerEvent) {
  if (!hold) return
  const { body, dx, dy, at } = hold
  const { x, y } = pointIn(event)
  const seconds = Math.max((event.timeStamp - at) / 1000, 0.004)
  // How fast it moves is what it is thrown with.
  body.vx = body.vx * 0.6 + ((x + dx - body.x) / seconds) * 0.4
  body.vy = body.vy * 0.6 + ((y + dy - body.y) / seconds) * 0.4
  body.x = x + dx
  body.y = y + dy
  hold.at = event.timeStamp
}

function release(event: PointerEvent) {
  if (!hold) return
  const { body, at } = hold
  hold = undefined
  body.isHeld = false
  const limit = (speed: number) => (event.timeStamp - at > 90 ? 0 : Math.max(-2600, Math.min(speed, 2600)))
  body.vx = limit(body.vx)
  body.vy = limit(body.vy)
  body.spin = body.vx / body.radius / 2
}

// ---------- The party ----------
function toggleParty() {
  isParty.value = !isParty.value
  if (!isParty.value) {
    stopMusic()
    say('Finally. Silence.')
    return
  }
  startMusic(onBeat)
  say('This is my song.')
  if (bodies.value.length < 12) makeItRain(12 - bodies.value.length)
}

function onBeat() {
  if (!isParty.value || !stage.value) return
  const floor = stage.value.clientHeight
  for (const body of bodies.value) {
    if (body.isHeld || Math.abs(body.vy) > 200) continue
    const isOnFloor = body.y > floor - body.radius - 6
    body.vy = -(isOnFloor ? 480 : 260) - Math.random() * 120
    body.vx += Math.random() * 160 - 80
    body.squash = 0.8
  }
}

function toggleSound() {
  isMuted.value = !isMuted.value
  setMuted(isMuted.value)
  save()
}

// ---------- Start and end ----------
function onKey(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return
  if ((event.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return
  typed = (typed + event.key.toLowerCase()).slice(-4)
  if (typed !== 'meow') return
  typed = ''
  say('You speak it well.')
  rainCats()
}

const onVisibility = () => pauseSound(document.hidden)

/** The first picture of an animation, for people who asked for less movement. */
async function stillOf(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  return canvas.toDataURL()
}

function letMove() {
  isMoving.value = true
  sources.value = KINDS.map((x) => x.src)
  danceSource.value = '/cats/dance.gif'
}

onMounted(async () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (Number.isSafeInteger(saved.pets) && saved.pets > 0) pets.value = saved.pets
    isMuted.value = saved.isMuted === true
  } catch {
    // Not ours, or not allowed. Start as a stranger.
  }
  setMuted(isMuted.value)
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onVisibility)
  thinking = window.setTimeout(think, 1800)

  isStill.value = matchMedia('(prefers-reduced-motion: reduce)').matches
  isMoving.value = !isStill.value
  if (isStill.value) {
    sources.value = await Promise.all(KINDS.map((x) => stillOf(x.src)))
    danceSource.value = await stillOf('/cats/dance.gif')
    // The button may have been faster.
    if (isMoving.value) letMove()
  } else {
    // Here before the first one falls.
    for (const { src } of KINDS) new Image().src = src
  }
})

onUnmounted(() => {
  cancelAnimationFrame(frame)
  window.clearTimeout(thinking)
  stopRain()
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('visibilitychange', onVisibility)
  closeSound()
})
</script>

<template>
  <div class="cat-page" :class="{ party: isParty, moving: isMoving }">
    <div ref="stage" class="stage" @pointerdown.self="dropHere">
      <img class="far" src="/cats/beach-still.webp" alt="" />
      <div class="beach" :class="nudge ? `nudged-${nudge % 2}` : undefined">
        <picture>
          <source v-if="!isStill || !isMoving" srcset="/cats/beach-still.webp" media="(prefers-reduced-motion: reduce)" />
          <img src="/cats/beach.webp" alt="A small black cat sits on a beach at night and looks at the sea" width="498" height="491" />
        </picture>
      </div>
      <div class="lights" aria-hidden="true" />
      <div class="moon" aria-hidden="true"><img v-if="isParty" :src="danceSource" alt="" width="640" height="600" /></div>

      <header>
        <h1>Cat</h1>
        <p role="status">
          <strong>{{ rank.name }}</strong> · {{ petsText }}
        </p>
        <p v-if="nextRank" class="next">{{ nextRank.pets - pets }} more to become: {{ nextRank.name }}</p>
      </header>

      <div class="spot">
        <button type="button" class="pet" aria-label="Pet the cat" @click="pet" />
      </div>
      <div class="spot voice">
        <Transition name="bubble">
          <p v-if="thought" :key="thought" class="thought">{{ thought }}</p>
        </Transition>
        <span
          v-for="x in floats"
          :key="x.id"
          class="float"
          aria-hidden="true"
          :style="{ left: `${x.x}%`, '--drift': `${x.drift}px` }"
          @animationend="floats = floats.filter((y) => y.id !== x.id)"
          >{{ x.text }}</span
        >
      </div>

      <img
        v-for="body in bodies"
        :key="body.id"
        class="other"
        :class="{ held: body.isHeld }"
        :src="sources[body.kind]"
        alt=""
        draggable="false"
        :style="styleOf(body)"
        @pointerdown="grab($event, body)"
        @pointermove="drag"
        @pointerup="release"
        @pointercancel="release"
      />
    </div>

    <div class="controls" role="toolbar" aria-label="Cat controls">
      <button type="button" class="button" @click="dropOne"><Cat :size="17" /> More cat</button>
      <button type="button" class="button" @click="rainCats"><CloudRain :size="17" /> Cat rain</button>
      <button type="button" class="button" :class="{ primary: isParty }" :aria-pressed="isParty" @click="toggleParty"><PartyPopper :size="17" /> Party</button>
      <button type="button" class="button" :disabled="!bodies.length" @click="washAway"><Waves :size="17" /> Tide</button>
      <button v-if="isStill && !isMoving" type="button" class="button" title="Your system asks for less movement, so the pictures stand still" @click="letMove"><Play :size="17" /> Let them move</button>
      <button type="button" class="button quiet" :aria-label="isMuted ? 'Turn sound on' : 'Turn sound off'" @click="toggleSound">
        <VolumeX v-if="isMuted" :size="18" /><Volume2 v-else :size="18" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.cat-page {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  height: calc(100dvh - var(--bar));
  min-height: 420px;
}

.stage {
  position: relative;
  overflow: hidden;
  background: #17121a;
  cursor: crosshair;
  user-select: none;
  touch-action: manipulation;
}

/* The picture is a square. Its own blurred copy fills the sides, stretched so that the shore goes on. */
.far,
.beach,
.lights,
.moon,
header {
  position: absolute;
  pointer-events: none;
}

.far {
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  filter: blur(22px) brightness(0.85);
}

.beach {
  top: 0;
  left: 50%;
  height: 100%;
  aspect-ratio: 498 / 491;
  translate: -50%;
  transform-origin: 44% 72%;
  mask-image: linear-gradient(90deg, transparent, #000 20%, #000 80%, transparent);
}

.beach img {
  width: 100%;
  height: 100%;
}

@media (max-aspect-ratio: 1) {
  .beach {
    mask-image: none;
  }
}

header {
  z-index: 2;
  top: 22px;
  left: 28px;
  text-shadow: 0 1px 12px #000;
}

h1 {
  font-size: clamp(34px, 5vw, 60px);
  font-weight: 750;
}

.next {
  color: var(--muted);
  font-size: 14px;
}

/* ---------- The cat ---------- */
/* Sized by the height like the picture, so it stays on the cat whatever the size of the window. */
.spot {
  position: absolute;
  top: 59%;
  left: 50%;
  height: 24%;
  aspect-ratio: 1;
  /* The camera moves a little, so this covers every place the cat gets to. */
  translate: -56%;
  pointer-events: none;
}

/* What the cat says is in front of any cat that lies on it. */
.voice {
  z-index: 2;
}

.pet {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  cursor: pointer;
  pointer-events: auto;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

.pet:focus-visible {
  border-radius: 50%;
}

.thought {
  position: absolute;
  bottom: calc(100% + 14px);
  left: 50%;
  width: max-content;
  max-width: min(270px, 74vw);
  padding: 10px 15px;
  border-radius: 18px;
  background: #f5efe6;
  color: #1d1917;
  font-size: 15px;
  font-weight: 560;
  line-height: 1.4;
  text-align: center;
  text-wrap: balance;
  translate: -50%;
  transform-origin: 50% 120%;
}

.thought::before,
.thought::after {
  content: '';
  position: absolute;
  left: 50%;
  border-radius: 50%;
  background: inherit;
}

.thought::before {
  bottom: -9px;
  width: 13px;
  height: 13px;
}

.thought::after {
  bottom: -18px;
  width: 7px;
  height: 7px;
}

.float {
  position: absolute;
  top: 10%;
  color: #ff8fa8;
  font-size: 21px;
  font-weight: 700;
  text-shadow: 0 1px 6px rgb(0 0 0 / 0.7);
  animation: fade 1.3s ease-out forwards;
  /* A short fade is fine without movement too. */
  animation-duration: 1.3s !important;
}

@keyframes rise {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
  20% {
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: translate(var(--drift), -130px) scale(1.25) rotate(calc(var(--drift) / 3px * 1deg));
  }
}

/* ---------- The other cats ---------- */
.other {
  position: absolute;
  top: 0;
  left: 0;
  max-width: none;
  cursor: grab;
  touch-action: none;
  will-change: transform;
  /* They are nearly as dark as the night. */
  filter: brightness(1.35);
}

.other.held {
  z-index: 1;
  cursor: grabbing;
}

/* ---------- The party ---------- */
.lights {
  inset: -30%;
  background: conic-gradient(#ff2d78, #ffb02d, #2dffc8, #2d8bff, #b52dff, #ff2d78);
  mix-blend-mode: overlay;
  opacity: 0;
  transition: opacity 0.8s;
}

.party .lights {
  opacity: 0.85;
}

.moon {
  top: 5%;
  left: 50%;
  width: min(30vh, 46vw);
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 50%;
  box-shadow:
    0 0 50px rgb(190 170 255 / 0.65),
    0 0 140px rgb(120 160 255 / 0.5);
  translate: -50% 90vh;
  opacity: 0;
}

.moving .moon {
  transition:
    translate 1.4s var(--ease),
    opacity 0.5s !important;
}

.party .moon {
  translate: -50%;
  opacity: 1;
}

.moon img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--line);
  background: var(--bg);
}

@media (max-width: 600px) {
  header {
    top: 14px;
    left: 18px;
  }

  .moon {
    top: 17%;
  }

  .controls {
    gap: 6px;
    padding: 10px 8px;
  }

  .controls .button {
    padding: 0 10px;
    font-size: 14px;
  }
}

/* ---------- Movement ---------- */
/* !important, because base.css switches all of it off when the system asks for less. Here the button has the last word. */
.moving .float {
  animation-name: rise;
}

/* Two names for the same movement, so that each pet starts it again. */
.moving .nudged-0 {
  animation: nudge 0.35s var(--ease) !important;
}

.moving .nudged-1 {
  animation: nudge-again 0.35s var(--ease) !important;
}

/* Slow on purpose: colors that flash are dangerous to some people. */
.moving.party .lights {
  animation: turn 9s linear infinite !important;
}

.moving .bubble-enter-active,
.moving .bubble-leave-active {
  transition:
    opacity 0.25s,
    scale 0.35s cubic-bezier(0.3, 1.6, 0.6, 1) !important;
}

.moving .bubble-enter-from,
.moving .bubble-leave-to {
  opacity: 0;
  scale: 0.5;
}

.cat-page:not(.moving) .moon {
  translate: -50%;
}

@keyframes nudge {
  40% {
    transform: scale(1.035, 1.02);
  }
}

@keyframes nudge-again {
  40% {
    transform: scale(1.035, 1.02);
  }
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

@keyframes fade {
  from {
    opacity: 0;
  }
  30% {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}
</style>
