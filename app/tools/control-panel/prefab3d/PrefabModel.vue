<script setup lang="ts">
import { FolderCog } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch, computed } from 'vue'
import FolderPicker from '../../rust-files/FolderPicker.vue'
import { useRustFiles } from '../../rust-files/use-rust-files'
import { number } from '../format'
import { usePanel } from '../panel'
import { messageOf } from '../toasts'
import { PrefabView, type PrefabPart, type Size } from '../../rust-files/render/prefab-view'

/** An entity in 3D, out of the Rust files on this computer. Shows a picture of it until then, or when there is no model. */
const props = defineProps<{ parts: PrefabPart[]; name: string; prefabId: number }>()

const { open } = usePanel()
/** The next entity is often one click away. */
const files = useRustFiles(30_000)
const { client, library, step, folder, found, indexed, error } = files

const box = useTemplateRef('box')
const canvas = useTemplateRef('canvas')
const isShown = ref(false)
const isLoading = ref(false)
/** The game's files have nothing to draw for it. */
const isEmpty = ref(false)
const problem = ref('')
const size = ref<Size | null>(null)
const assets = ref<{ done: number; total: number } | null>(null)
const hasPicture = ref(true)
let view: PrefabView | null = null
let observer: ResizeObserver | undefined

/** Moving or damaging an entity doesn't change its model. */
const wanted = computed(() => (library.value ? JSON.stringify(props.parts) : ''))

const progress = computed(() => {
  if (step.value === 'scan') return { part: 0.03, text: `Opening ${folder.value}` }
  if (step.value === 'index') return { part: 0.05 + 0.35 * (indexed.value / (found.value || 1)), text: `Opening ${folder.value}, ${number(indexed.value)} of ${number(found.value)} files` }
  if (!assets.value) return { part: 0.45, text: 'Finding the model' }
  return { part: 0.5 + 0.5 * (assets.value.done / assets.value.total), text: `${number(assets.value.done)} of ${number(assets.value.total)} models and textures` }
})

function closeView() {
  view?.dispose()
  view = null
  isShown.value = false
}

async function show() {
  if (!wanted.value || !client.value || !canvas.value) return
  const asked = wanted.value
  problem.value = ''
  isEmpty.value = false
  assets.value = null
  isLoading.value = true
  try {
    const current = (view ??= new PrefabView(canvas.value, client.value))
    const result = await current.show(JSON.parse(asked) as PrefabPart[], (done, total) => {
      if (asked === wanted.value) assets.value = { done, total }
    })
    if (result === undefined || current !== view) return
    size.value = result
    isShown.value = result !== null
    isEmpty.value = result === null
  } catch (ex) {
    if (asked === wanted.value) problem.value = messageOf(ex)
  }
  if (asked === wanted.value) isLoading.value = false
}

onMounted(() => {
  observer = new ResizeObserver(() => view?.resize())
  observer.observe(box.value!)
  // After the page has the canvas that goes with the folder.
  watch(wanted, show, { immediate: true, flush: 'post' })
})
// Another folder has other workers behind it.
watch(client, closeView)
watch(
  () => props.prefabId,
  () => (hasPicture.value = true)
)
onBeforeUnmount(() => {
  observer?.disconnect()
  closeView()
})

const metres = (value: number) => (value < 10 ? value.toFixed(1) : Math.round(value).toString())
</script>

<template>
  <div ref="box" class="model">
    <img v-if="!isShown && hasPicture" :src="`https://cdn.carbonmod.gg/prefabs/${prefabId}.png`" alt="" :class="{ waiting: isLoading || step }" @error="hasPicture = false" />
    <!-- A canvas can't get another WebGL context after its first was let go. -->
    <canvas
      :key="library ? 'open' : 'closed'"
      ref="canvas"
      :class="{ shown: isShown }"
      role="img"
      :aria-label="`${name} in 3D. The left and right arrow keys turn it.`"
      :tabindex="isShown ? 0 : -1"
      @keydown.left.prevent="view?.turn(-0.3)"
      @keydown.right.prevent="view?.turn(0.3)"
    />
    <button v-if="library" type="button" class="folder" aria-label="Change Rust’s folder" title="Change Rust’s folder" @click="open('settings', 'files')"><FolderCog :size="15" /></button>
    <div v-if="isLoading || step" class="loading" role="status">
      <div class="bar"><i :style="{ transform: `scaleX(${progress.part})` }" /></div>
      <p v-if="!isShown" class="numbers">{{ progress.text }}</p>
    </div>
    <p v-else-if="problem" class="note" role="alert">It couldn’t be drawn. {{ problem }} <button type="button" class="link" @click="show">Try again</button></p>
    <p v-else-if="isEmpty" class="note">Your game’s files have no model for this one.</p>
    <div v-else-if="!library" class="pick">
      <p>Pick the folder Rust is installed in to see the real thing in 3D: Steam › steamapps › common › Rust, or a Ferrite client’s folder. Nothing is uploaded.</p>
      <FolderPicker :files="files" />
      <p v-if="error" class="problem" role="alert">{{ error }}</p>
    </div>
    <p v-else-if="isShown && size" class="size numbers" title="Width, height and depth">{{ size.map(metres).join(' × ') }} m</p>
  </div>
</template>

<style scoped>
.model {
  position: relative;
  display: grid;
  min-height: 270px;
  overflow: hidden;
  background: radial-gradient(circle at 50% 42%, #55504a, #2b2826 78%);
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  pointer-events: none;
  cursor: grab;
  transition: opacity 0.25s;
}

canvas.shown {
  opacity: 1;
  pointer-events: auto;
}

canvas:active {
  cursor: grabbing;
}

canvas:focus-visible {
  outline-offset: -3px;
}

img {
  place-self: center;
  width: 150px;
  height: 150px;
  margin: 16px 0;
  object-fit: contain;
  transition: opacity 0.2s;
}

img.waiting {
  opacity: 0.45;
}

.loading,
.note,
.pick,
.size {
  align-self: end;
  position: relative;
  color: rgb(255 255 255 / 0.78);
  font-size: 13px;
}

.loading {
  display: grid;
  gap: 6px;
  padding: 0 16px 14px;
  pointer-events: none;
}

.bar {
  height: 3px;
  overflow: hidden;
  background: rgb(255 255 255 / 0.16);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

.folder {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: rgb(255 255 255 / 0.6);
}

.folder:hover {
  color: #fff;
}

.note {
  padding: 0 16px 12px;
}

.pick {
  display: grid;
  gap: 10px;
  padding: 12px 16px 14px;
  background: rgb(15 14 14 / 0.45);
}

.pick code {
  color: #fff;
}

.problem {
  color: var(--warn);
}

.size {
  justify-self: end;
  padding: 0 12px 8px;
  color: rgb(255 255 255 / 0.6);
  pointer-events: none;
}
</style>
