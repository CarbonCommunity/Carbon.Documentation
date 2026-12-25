<script setup lang="ts">
import { Maximize, Minimize, Minus, Moon, Plus } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref, shallowRef, useTemplateRef } from 'vue'
import { MAP_ENTITY, mapEntities, type MapEntity } from '../server/calls'
import { hour, number } from './format'
import { namedPlaces, placesOf } from './map-labels'
import { usePanel, usePoll } from './panel'
import { messageOf } from './toasts'
import Notice from './ui/Notice.vue'
import { useMapView } from './use-map-view'

/** The flat map with players on it. Fills the box it is in. */
/** `isPreview` leaves only the picture, with nothing to press. */
defineProps<{ isPreview?: boolean }>()
const { entry, session, can, open } = usePanel()
const settings = computed(() => entry.saved.MapSettings)
const hasPlayers = computed(() => can('map_entities') && can('players_view'))

const MAX_ZOOM = 12
const root = useTemplateRef('root')
const box = useTemplateRef('box')
const problem = ref('')
const entities = shallowRef<MapEntity[]>([])
const gameHour = ref<number | null>(null)
const isFull = ref(false)

const { size, view, zoom, reset, handlers } = useMapView(box, { maxZoom: MAX_ZOOM })

const map = computed(() => session.data.map)
const places = computed(() => (map.value && box.value ? placesOf(map.value.info.monuments, getComputedStyle(box.value).fontFamily) : []))
const named = computed(() => namedPlaces(places.value, size.value * view.zoom))
const light = computed(() => {
  if (!settings.value.nightMode || gameHour.value === null) return 1
  const fromNoon = Math.abs(gameHour.value - 12)
  return fromNoon < 6 ? 1 : Math.max(0.4, 1 - (fromNoon - 6) * 0.2)
})
const counts = computed(() => [MAP_ENTITY.online, MAP_ENTITY.sleeping].map((type) => entities.value.filter((x) => x.type === type).length))

async function load() {
  problem.value = ''
  try {
    await session.loadMap()
  } catch (error) {
    problem.value = messageOf(error)
  }
}

usePoll(async () => {
  if (!hasPlayers.value || !map.value || settings.value.trackedTypes.length === 0) {
    if (settings.value.trackedTypes.length === 0) entities.value = []
    return
  }
  const answer = await mapEntities(session.link, settings.value.trackedTypes)
  entities.value = answer.entities
  gameHour.value = answer.hour
}, 1500)

function toggleType(type: number) {
  const types = settings.value.trackedTypes
  settings.value.trackedTypes = types.includes(type) ? types.filter((x) => x !== type) : [...types, type]
  entities.value = entities.value.filter((x) => settings.value.trackedTypes.includes(x.type))
}

const placed = (x: number, y: number) => ({ left: `${x * 100}%`, top: `${(1 - y) * 100}%` })

/** The player behind a dot. The map only knows the entity, and the list at hand can be older than the dot. */
async function openPlayer(entity: MapEntity) {
  const find = (players: typeof session.data.players) => players && [...players.online, ...players.sleeping].find((x) => x.entityId === entity.netId)
  const player = find(session.data.players) ?? find(await session.refreshPlayers().catch(() => null))
  if (root.value) open('players', player?.steamId)
}

const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : root.value?.requestFullscreen())
const onFull = () => (isFull.value = document.fullscreenElement === root.value)

onMounted(() => {
  void load()
  document.addEventListener('fullscreenchange', onFull)
})
onUnmounted(() => document.removeEventListener('fullscreenchange', onFull))
</script>

<template>
  <div ref="root" class="map" :inert="isPreview">
    <div v-if="!isPreview" v-show="map" class="bar">
      <template v-if="hasPlayers">
        <button type="button" class="button small" :aria-pressed="settings.trackedTypes.includes(MAP_ENTITY.online)" @click="toggleType(MAP_ENTITY.online)"><i class="dot" />Players <span class="numbers">{{ number(counts[0]) }}</span></button>
        <button type="button" class="button small" :aria-pressed="settings.trackedTypes.includes(MAP_ENTITY.sleeping)" @click="toggleType(MAP_ENTITY.sleeping)"><i class="dot sleeping" />Sleepers <span class="numbers">{{ number(counts[1]) }}</span></button>
      </template>
      <button type="button" class="button small" :aria-pressed="settings.showMarkers" @click="settings.showMarkers = !settings.showMarkers">Names</button>
      <button v-if="hasPlayers" type="button" class="button small" :aria-pressed="settings.nightMode" title="Darken the map when it’s night on the server" @click="settings.nightMode = !settings.nightMode"><Moon :size="14" />Night</button>
      <span v-if="gameHour !== null" class="time numbers" title="Time on the server">{{ hour(gameHour) }}</span>
    </div>

    <div
      ref="box"
      class="view"
      tabindex="0"
      role="group"
      aria-label="Map. Arrow keys move it, plus and minus zoom."
      v-on="handlers"
      @dblclick="zoom(2, $event.clientX, $event.clientY)"
    >
      <Notice v-if="problem" title="The map didn’t arrive" text="Carbon draws it once the server has started. Try again in a minute."><button type="button" class="button" @click="load">Try again</button></Notice>
      <Notice v-else-if="!map" title="Loading the map" is-loading />
      <div v-else class="layer" :style="{ width: `${size * view.zoom}px`, height: `${size * view.zoom}px`, transform: `translate(${view.x}px, ${view.y}px)` }">
        <img :src="map.url" alt="Map of the server" draggable="false" :style="{ filter: light < 1 ? `brightness(${light})` : undefined }" />
        <template v-if="settings.showMarkers">
          <span v-for="spot in places" :key="spot.id" class="place" :class="{ named: named.has(spot.id), marked: spot.color }" :style="{ ...placed(spot.x, spot.y), '--mark': spot.color }"
            ><i class="spot" /><span><i v-if="spot.color" />{{ spot.name }}</span></span
          >
        </template>
        <button v-for="entity in entities" :key="entity.netId" type="button" class="player" :class="{ sleeping: entity.type === MAP_ENTITY.sleeping }" :style="placed(entity.x, entity.y)" :aria-label="entity.label || 'Player'" @click="openPlayer(entity)">
          <i class="dot" :class="{ sleeping: entity.type === MAP_ENTITY.sleeping }" /><span>{{ entity.label }}</span>
        </button>
      </div>
    </div>

    <div v-if="!isPreview" v-show="map" class="zoom">
      <button type="button" class="button small" aria-label="Zoom in" title="Zoom in" :disabled="view.zoom >= MAX_ZOOM" @click="zoom(1.5)"><Plus :size="15" /></button>
      <button type="button" class="button small" aria-label="Zoom out" title="Zoom out" :disabled="view.zoom <= 1" @click="zoom(1 / 1.5)"><Minus :size="15" /></button>
      <button v-if="view.zoom > 1" type="button" class="button small" @click="reset">Reset</button>
      <button type="button" class="button small" @click="toggleFull"><Minimize v-if="isFull" :size="14" /><Maximize v-else :size="14" />{{ isFull ? 'Leave full screen' : 'Full screen' }}</button>
    </div>
  </div>
</template>

<style scoped>
.map {
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100%;
  background: var(--bg-sunken);
}

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.bar .button {
  padding: 0 10px;
  color: var(--faint);
}

.bar .button[aria-pressed='true'] {
  color: var(--text);
}

.bar .button[aria-pressed='false'] {
  background: none;
}

.time {
  margin-left: auto;
  color: var(--muted);
  font-size: 14px;
}

.view {
  position: relative;
  grid-row: 2;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.view:active {
  cursor: grabbing;
}

.view:focus-visible {
  outline-offset: -2px;
}

.layer {
  position: absolute;
  top: 0;
  left: 0;
}

img {
  width: 100%;
  height: 100%;
}

.dot {
  display: block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--ember);
  box-shadow: 0 0 0 2px var(--bg-sunken);
}

.dot.sleeping {
  background: var(--muted);
}

[aria-pressed='false'] .dot {
  opacity: 0.4;
}

.place,
.player {
  position: absolute;
  width: 0;
  height: 0;
}

/* A dot where its name has no room. Pointing at it shows the name. */
.spot {
  position: absolute;
  top: -4px;
  left: -4px;
  width: 8px;
  height: 8px;
  border: 2px solid rgb(15 14 14 / 0.8);
  border-radius: 50%;
  background: var(--mark, var(--text));
}

/* The color can be as dark as the map. */
.marked > .spot {
  border-color: rgb(255 255 255 / 0.75);
}

.spot::after {
  content: '';
  position: absolute;
  inset: -6px;
}

.place:not(.named) > span {
  opacity: 0;
}

.place.named > .spot {
  display: none;
}

.place.named {
  z-index: 1;
}

.place:not(.named):hover {
  z-index: 2;
}

.place:not(.named):hover > span {
  bottom: 9px;
  opacity: 1;
  transform: translateX(-50%);
}

.place span,
.player span {
  position: absolute;
  padding: 1px 5px;
  border-radius: var(--radius);
  background: rgb(15 14 14 / 0.72);
  color: var(--text);
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
}

.place > span {
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.place > span i {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 5px;
  border-radius: 50%;
  background: var(--mark);
}

.player {
  z-index: 2;
  transition:
    left 1.4s linear,
    top 1.4s linear;
}

.player .dot {
  position: absolute;
  top: -5px;
  left: -5px;
}

/* A larger area to hit than the dot. */
.player .dot::after {
  content: '';
  position: absolute;
  inset: -8px;
}

.player span {
  bottom: 9px;
  opacity: 0;
  transform: translateX(-50%);
  pointer-events: none;
}

.player:hover,
.player:focus-visible {
  z-index: 3;
}

.player:hover span,
.player:focus-visible span {
  opacity: 1;
}

.player:focus-visible {
  outline: none;
}

.player:focus-visible .dot {
  outline: 2px solid var(--text);
  outline-offset: 3px;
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

@media (pointer: coarse) {
  .zoom .button {
    min-width: 40px;
  }
}

@media (max-width: 800px) {
  .bar {
    flex-wrap: nowrap;
    padding: 8px 12px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .bar > * {
    flex: none;
  }
}
</style>
