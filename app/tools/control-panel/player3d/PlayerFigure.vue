<script setup lang="ts">
import { FolderCog, Pause, PersonStanding, Play } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import FolderPicker from '../../rust-files/FolderPicker.vue'
import { useRustFiles } from '../../rust-files/use-rust-files'
import { number, plural } from '../format'
import { nameOfItem } from '../items'
import { usePanel } from '../panel'
import { messageOf } from '../toasts'
import { FigureView } from './figure-view'

/** A player in 3D with their clothes on, out of the Rust files on this computer. */
const props = defineProps<{ steamId: string; name: string; /** Short names of what they wear, null while that isn't known. */ clothing: string[] | null; /** Shows what is on their back. */ isTurned?: boolean }>()

const { open } = usePanel()
/** The next player is often one click away. */
const files = useRustFiles(30_000)
const { client, library, step, folder, found, indexed, error } = files

const box = useTemplateRef('box')
const canvas = useTemplateRef('canvas')
const isShown = ref(false)
const problem = ref('')
const missing = ref<string[]>([])
/** Models and textures of the figure on its way, null when there is none or it isn't known yet. */
const assets = ref<{ done: number; total: number } | null>(null)
const isDressing = ref(false)
const isPaused = ref(false)
let view: FigureView | null = null
let observer: ResizeObserver | undefined

/** The order of the slots makes no difference. */
const wanted = computed(() => (library.value && props.clothing ? JSON.stringify([props.steamId, [...props.clothing].sort()]) : ''))

/** All of it as one bar: opening the files, finding the clothes, then the models and textures. */
const progress = computed(() => {
  if (step.value === 'scan') return { part: 0.03, title: `Opening ${folder.value}`, text: found.value ? `${number(found.value)} files found` : 'Looking for the game’s files' }
  if (step.value === 'index') return { part: 0.05 + 0.25 * (indexed.value / (found.value || 1)), title: `Opening ${folder.value}`, text: `${number(indexed.value)} of ${number(found.value)} files` }
  if (!props.clothing) return { part: 0.3, title: 'Loading the inventory', text: 'Waiting for the server' }
  if (!assets.value) return { part: 0.38, title: `Dressing ${props.name}`, text: 'Finding the clothes' }
  const { done, total } = assets.value
  return { part: 0.45 + 0.55 * (done / total), title: `Dressing ${props.name}`, text: done < total ? `${number(done)} of ${number(total)} models and textures` : 'Getting ready to draw' }
})

function closeView() {
  view?.dispose()
  view = null
  isShown.value = false
}

async function show() {
  if (!wanted.value || !client.value || !canvas.value) return
  const asked = wanted.value
  const [steamId, clothing] = JSON.parse(asked) as [string, string[]]
  problem.value = ''
  assets.value = null
  isDressing.value = true
  try {
    view ??= new FigureView(canvas.value, client.value)
    view.isPaused = isPaused.value
    if (props.isTurned) view.showSide(true)
    const current = view
    const figure = await client.value.figure({ steamId, clothing })
    if (current !== view || asked !== wanted.value) return
    if (await current.show(figure, (done, total) => (assets.value = { done, total }))) {
      isShown.value = true
      missing.value = figure.missing
    }
  } catch (ex) {
    if (asked === wanted.value) problem.value = messageOf(ex)
  }
  if (asked === wanted.value) isDressing.value = false
}

onMounted(() => {
  observer = new ResizeObserver(() => view?.resize())
  observer.observe(box.value!)
  // After the page has the canvas that goes with the folder.
  watch(wanted, show, { immediate: true, flush: 'post' })
})
// Another folder has other workers behind it.
watch(client, closeView)
onBeforeUnmount(() => {
  observer?.disconnect()
  closeView()
})

watch(isPaused, (value) => {
  if (view) view.isPaused = value
})

watch(
  () => props.isTurned,
  (value) => view?.showSide(value)
)

function drag(event: PointerEvent) {
  if (canvas.value?.hasPointerCapture(event.pointerId)) view?.turn(event.movementX)
}
</script>

<template>
  <div ref="box" class="figure" :class="{ 'without-files': !library && !step && !problem }">
    <!-- A canvas can't get another WebGL context after its first was let go. -->
    <canvas
      :key="library ? 'open' : 'closed'"
      ref="canvas"
      :class="{ shown: isShown }"
      role="img"
      :aria-label="`${name} in 3D. The left and right arrow keys turn the figure.`"
      :tabindex="isShown ? 0 : -1"
      @pointerdown="canvas?.setPointerCapture($event.pointerId)"
      @pointermove="drag"
      @keydown.left.prevent="view?.turn(-24)"
      @keydown.right.prevent="view?.turn(24)"
    />
    <button v-if="library" type="button" class="folder" aria-label="Change Rust’s folder" title="Change Rust’s folder" @click="open('settings', 'files')"><FolderCog :size="15" /></button>
    <button v-if="isShown" type="button" class="pause" :aria-label="isPaused ? 'Play the animation' : 'Pause the animation'" :title="isPaused ? 'Play' : 'Pause'" @click="isPaused = !isPaused"><component :is="isPaused ? Play : Pause" :size="15" /></button>
    <div v-if="problem" class="state" role="alert">
      <p>The figure couldn’t be drawn. {{ problem }}</p>
      <button type="button" class="button small" @click="show">Try again</button>
    </div>
    <div v-else-if="!library && !step" class="state">
      <p>Have Rust on this computer? Pick the folder it’s installed in to see {{ name }} here, with their clothes on. The files are read here and never uploaded.</p>
      <FolderPicker :files="files" class="picker" />
      <p class="where">Steam › steamapps › common › Rust, or a Ferrite client’s folder</p>
      <p v-if="error" class="problem" role="alert">{{ error }}</p>
    </div>
    <div v-else-if="!isShown" class="loading">
      <PersonStanding class="person" :size="180" :stroke-width="0.6" aria-hidden="true" />
      <p class="title" role="status">{{ progress.title }}</p>
      <div class="bar" role="progressbar" :aria-label="progress.title" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(progress.part * 100)"><i :style="{ transform: `scaleX(${progress.part})` }" /></div>
      <p class="numbers">{{ progress.text }}</p>
    </div>
    <div v-else-if="isDressing" class="changing" role="status">
      <span class="sr-only">Changing clothes</span>
      <div class="bar"><i :style="{ transform: `scaleX(${progress.part})` }" /></div>
    </div>
    <p v-else-if="missing.length" class="missing">{{ plural(missing.length, 'item') }} {{ missing.length === 1 ? 'isn’t' : 'aren’t' }} in your game’s files: {{ missing.map(nameOfItem).join(', ') }}</p>
  </div>
</template>

<style scoped>
.figure {
  position: relative;
  display: grid;
  min-height: 0;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: grab;
  touch-action: pan-y;
  transition: opacity 0.25s;
}

canvas.shown {
  opacity: 1;
}

canvas:active {
  cursor: grabbing;
}

.pause,
.folder {
  position: absolute;
  right: 0;
  bottom: 4px;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: var(--faint);
}

.folder {
  right: 32px;
}

.pause:hover,
.folder:hover {
  color: var(--text);
}

.state {
  position: relative;
  display: grid;
  place-self: center;
  justify-items: center;
  gap: 12px;
  max-width: 340px;
  padding: 16px;
  color: var(--muted);
  font-size: 14px;
  text-align: center;
  text-wrap: pretty;
}

.picker {
  justify-content: center;
}

.loading {
  position: relative;
  display: grid;
  place-self: center;
  justify-items: center;
  gap: 10px;
  width: min(280px, 80%);
  color: var(--muted);
  font-size: 13.5px;
  text-align: center;
}

.person {
  margin-bottom: 12px;
  color: var(--faint);
  animation: breathe 2.4s ease-in-out infinite alternate;
}

.title {
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
}

.bar {
  width: 100%;
  height: 4px;
  overflow: hidden;
  background: rgb(236 232 226 / 0.12);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.25s;
}

.changing {
  position: relative;
  align-self: end;
  justify-self: center;
  width: 160px;
  margin-bottom: 12px;
}

@keyframes breathe {
  from {
    opacity: 0.18;
  }
  to {
    opacity: 0.45;
  }
}

.where {
  color: var(--faint);
  font-size: 12.5px;
}

.problem {
  color: var(--warn);
}

.missing {
  position: relative;
  align-self: end;
  color: var(--warn);
  font-size: 12.5px;
  text-align: center;
}
</style>
