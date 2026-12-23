<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import type { AssetClient } from '../rust-files/client'
import { PrefabView } from '../rust-files/render/prefab-view'
import type { Section } from './kinds'
import type { Thumbnails } from './thumbnails'

/** A prefab or model to turn around, or a material on a ball. */
const props = defineProps<{ path: string; section: Section; client: AssetClient; thumbnails: Thumbnails; isEffect: boolean }>()
const emit = defineEmits<{ facts: [facts: [string, string][]] }>()

const canvas = useTemplateRef('canvas')
const state = ref<'loading' | 'shown' | 'empty' | 'failed'>('loading')
const problem = ref('')
const progress = ref({ done: 0, total: 0 })
let view: PrefabView | null = null
let observer: ResizeObserver | undefined
let isGone = false

const isMaterial = computed(() => props.section === 'material')
const metres = (value: number) => (value < 10 ? value.toFixed(2) : Math.round(value).toString())

async function show() {
  state.value = 'loading'
  problem.value = ''
  props.thumbnails.pause(true)
  try {
    view ??= new PrefabView(canvas.value!, props.client)
    const onProgress = (done: number, total: number) => (progress.value = { done, total })
    const key = isMaterial.value ? await props.client.materialKey(props.path) : null
    if (isGone) return
    const size = isMaterial.value
      ? key && (await view.showMaterial(key, onProgress))
      : await view.show([{ paths: [props.path], position: [0, 0, 0], rotation: [0, 0, 0] }], onProgress)
    if (isGone || size === undefined) return
    state.value = size ? 'shown' : 'empty'
    if (size && !isMaterial.value) emit('facts', [['Size', `${size.map(metres).join(' × ')} m`]])
  } catch (ex) {
    if (isGone) return
    problem.value = ex instanceof Error ? ex.message : String(ex)
    state.value = 'failed'
  } finally {
    if (!isGone) props.thumbnails.pause(false)
  }
}

onMounted(() => {
  observer = new ResizeObserver(() => view?.resize())
  observer.observe(canvas.value!)
  void show()
})
onBeforeUnmount(() => {
  isGone = true
  observer?.disconnect()
  view?.dispose()
  props.thumbnails.pause(false)
})
</script>

<template>
  <div class="stage">
    <canvas
      ref="canvas"
      :class="{ shown: state === 'shown' }"
      role="img"
      :aria-label="`${path} in 3D. The left and right arrow keys turn it.`"
      :tabindex="state === 'shown' ? 0 : -1"
      @keydown.left.prevent="view?.turn(-0.3)"
      @keydown.right.prevent="view?.turn(0.3)"
    />
    <div v-if="state === 'loading'" class="loading" role="status">
      <div class="bar"><i :style="{ transform: `scaleX(${progress.total ? progress.done / progress.total : 0.04})` }" /></div>
      <p>{{ progress.total ? `${progress.done} of ${progress.total} models and textures` : 'Reading it' }}</p>
    </div>
    <p v-else-if="state === 'empty'" class="message">{{ isEffect ? 'An effect. It only shows and sounds in the game.' : isMaterial ? 'This material can’t be drawn on its own.' : 'There is no model in it.' }}</p>
    <p v-else-if="state === 'failed'" class="message" role="alert">It couldn’t be drawn. {{ problem }} <button type="button" @click="show">Try again</button></p>
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  display: grid;
  height: clamp(260px, 42dvh, 460px);
  border-bottom: 1px solid var(--line);
  background: radial-gradient(circle at 50% 42%, #55504a, #2b2826 78%);
  color: rgb(255 255 255 / 0.75);
  font-size: 13.5px;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: grab;
  transition: opacity 0.25s;
}

canvas.shown {
  opacity: 1;
}

canvas:active {
  cursor: grabbing;
}

canvas:focus-visible {
  outline-offset: -3px;
}

.loading {
  position: relative;
  display: grid;
  gap: 7px;
  align-self: end;
  padding: 0 20px 16px;
  font-variant-numeric: tabular-nums;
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

.message {
  position: relative;
  place-self: center;
  max-width: 30ch;
  text-align: center;
}

.message button {
  text-decoration: underline;
}
</style>
