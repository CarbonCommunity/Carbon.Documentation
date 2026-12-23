<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { Picture } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'
import { isNormalMap, PictureRenderer } from '../rust-files/render/picture-renderer'
import { BACKS, look } from './look'
import type { Look } from './snippets'

/** A picture as large as it fits, with what a sprite can do in an interface: a color, and stretching between its edges. */
const props = defineProps<{ path: string; client: AssetClient; isSprite: boolean }>()
const emit = defineEmits<{ facts: [facts: [string, string][]]; sliceable: [] }>()

const MAX_SIZE = 2048

const canvas = useTemplateRef('canvas')
const picture = shallowRef<Picture | null>(null)
const isLoading = ref(true)
const problem = ref('')
const back = computed(() => look.back ?? (props.isSprite ? 'dark' : 'checks'))
const hasAlpha = computed(() => props.isSprite || look.isTransparent)
const isTinted = computed(() => look.color.some((x) => x !== 1))
const sliced = ref('')
let renderer: PictureRenderer | null = null
let isGone = false

const hex = computed({
  get: () => `#${look.color.slice(0, 3).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`,
  set: (value) => (look.color = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255).concat(look.color[3]) as Look['color']),
})
const alpha = computed({
  get: () => look.color[3],
  set: (value) => (look.color = [...look.color.slice(0, 3), Number(value)] as Look['color']),
})

/** Lines of the picture that stay as they are: Unity counts them left, bottom, right, top. */
const slice = computed(() => {
  const { border, width, fullWidth } = picture.value ?? {}
  if (!border || !width || !fullWidth) return null
  const [left, bottom, right, top] = border
  const scale = width / fullWidth
  const order = [top, right, bottom, left]
  return { borderImageSlice: `${order.map((x) => Math.round(x * scale)).join(' ')} fill`, borderImageWidth: order.map((x) => `${Math.min(x, 90)}px`).join(' ') }
})

function draw() {
  if (!picture.value || !canvas.value) return
  renderer ??= new PictureRenderer()
  const drawn = renderer.draw(picture.value, { hasAlpha: hasAlpha.value, isNormal: isNormalMap(props.path), tint: props.isSprite ? look.color : undefined })
  if (!drawn) {
    problem.value = 'This computer’s graphics can’t show this kind of picture.'
    return
  }
  canvas.value.width = drawn.width
  canvas.value.height = drawn.height
  canvas.value.getContext('2d')!.drawImage(drawn, 0, 0)
  sliced.value = slice.value ? canvas.value.toDataURL() : ''
}

onMounted(async () => {
  try {
    const found = await props.client.picture(props.path, MAX_SIZE)
    if (isGone) return
    if (found) {
      picture.value = found
      emit('facts', [
        ['Size', `${found.fullWidth} × ${found.fullHeight}`],
        ['Stored as', found.format],
        ...(found.border ? [['Edges to slice', found.border.map((x) => Math.round(x)).join(', ')] as [string, string]] : []),
      ])
      if (slice.value) emit('sliceable')
      draw()
    } else problem.value = 'This kind of picture can’t be shown here.'
  } catch (ex) {
    if (!isGone) problem.value = `It couldn’t be read. ${ex instanceof Error ? ex.message : ex}`
  }
  isLoading.value = false
})
watch([() => look.color, hasAlpha], draw)
onBeforeUnmount(() => {
  isGone = true
  renderer?.dispose()
})
</script>

<template>
  <div>
    <div class="stage" :class="back">
      <canvas v-show="picture && !problem && !(look.isSliced && slice)" ref="canvas" role="img" :aria-label="path" />
      <div v-if="look.isSliced && slice" class="sliced" :style="{ ...slice, borderImageSource: `url(${sliced})` }" role="img" aria-label="The sprite stretched between its edges" />
      <p v-if="problem" role="alert">{{ problem }}</p>
      <p v-else-if="isLoading" role="status">Loading</p>
    </div>
    <div class="options">
      <div class="backs" role="group" aria-label="Background">
        <button v-for="x in BACKS" :key="x" type="button" :class="x" :aria-pressed="x === back" :aria-label="`${x[0].toUpperCase()}${x.slice(1)} background`" :title="`${x[0].toUpperCase()}${x.slice(1)}`" @click="look.back = x" />
      </div>
      <template v-if="isSprite">
        <label title="Color"><span class="sr-only">Color</span><input v-model="hex" type="color" /></label>
        <label class="alpha">Opacity <input v-model="alpha" type="range" min="0" max="1" step="0.05" /></label>
        <button v-if="isTinted" type="button" class="reset" @click="look.color = [1, 1, 1, 1]">Reset color</button>
        <label v-if="slice"><input v-model="look.isSliced" type="checkbox" /> Sliced</label>
      </template>
      <label v-else><input v-model="look.isTransparent" type="checkbox" /> Transparency</label>
    </div>
  </div>
</template>

<style scoped>
.stage {
  display: grid;
  place-items: center;
  height: clamp(240px, 38dvh, 420px);
  padding: 26px;
  color: rgb(255 255 255 / 0.7);
  font-size: 13.5px;
  text-align: center;
}

canvas {
  min-width: 0;
  max-width: 100%;
  min-height: 0;
  max-height: 100%;
}

.sliced {
  width: min(280px, 100%);
  height: 130px;
  border-style: solid;
  border-width: 0;
}

.checks {
  background: repeating-conic-gradient(#33302d 0 25%, #262422 0 50%) 50% / 20px 20px;
}

.dark {
  background: #1f1d1b;
}

.light {
  background: #cfcac2;
}

.stage.light {
  color: #3b3733;
}

.options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  min-height: 46px;
  padding: 6px 20px;
  border-block: 1px solid var(--line);
  color: var(--muted);
  font-size: 13px;
}

.options label {
  display: inline-flex;
  gap: 7px;
  align-items: center;
}

.backs {
  display: flex;
  gap: 6px;
}

.backs button {
  width: 24px;
  height: 24px;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
}

.backs .checks {
  background-size: 10px 10px;
}

.backs [aria-pressed='true'] {
  outline: 2px solid var(--ember);
  outline-offset: 1px;
  border-radius: 50%;
}

.reset {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.reset:hover {
  color: var(--text);
}

input[type='color'] {
  width: 30px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 3px;
  background: none;
  cursor: pointer;
}

input[type='color']::-webkit-color-swatch-wrapper {
  padding: 0;
}

input[type='color']::-webkit-color-swatch {
  border: 0;
}

input[type='range'] {
  width: 84px;
  accent-color: var(--ember);
}

input[type='checkbox'] {
  accent-color: var(--ember-deep);
}
</style>
