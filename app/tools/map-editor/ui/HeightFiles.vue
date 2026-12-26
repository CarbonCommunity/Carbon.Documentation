<script setup lang="ts">
import { FileDown, FileUp } from '@lucide/vue'
import { computed, inject, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import { FLOOR, HEIGHT, wholeOf } from '../model/grids'
import { fitHeights, readHeights, writeHeights } from '../model/height-tasks'
import { moveCoast } from '../terrain/coast'
import { carryObjects } from '../terrain/carry'
import type { HeightPicture } from '../terrain/height-files'
import RangeField from './RangeField.vue'

/** The land of the whole map to and from other programs, as a picture or a plain list of numbers. */
const editor = inject(editorKey)!
const input = useTemplateRef('input')
const canvas = useTemplateRef('canvas')
const busy = ref('')
const problem = ref('')
const found = shallowRef<{ picture: HeightPicture; name: string } | null>(null)
const range = reactive({ low: FLOOR, high: FLOOR + HEIGHT, isFlipped: false })
const movesObjects = ref(true)
const movesCoast = ref(true)
watch(editor.document, () => (found.value = null))

async function attempt(text: string, run: () => Promise<void>) {
  busy.value = text
  problem.value = ''
  try {
    await run()
  } catch (ex) {
    problem.value = (ex as Error).message
  }
  busy.value = ''
}

const save = (isRaw: boolean) => attempt('Writing the file', async () => {
  const { grids, name } = editor.document.value!
  const { data, res } = grids.height
  const url = URL.createObjectURL(await writeHeights(data as Int16Array, res, isRaw))
  Object.assign(window.document.createElement('a'), { href: url, download: `${name.value.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'map'}-heights.${isRaw ? 'raw' : 'png'}` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
})

function pick(event: Event) {
  const field = event.target as HTMLInputElement
  const file = field.files?.[0]
  field.value = ''
  if (!file) return
  found.value = null
  void attempt('Reading the file', async () => {
    const picture = await readHeights(file)
    // Land saved here only fills a little of what a map can hold. Other pictures go from black to white, which would be a kilometre.
    const { low, high } = spanOf(picture)
    const isWide = high - low > 0.4
    // Unity begins its RAW files in the south, and so does this.
    Object.assign(range, { low: isWide ? -30 : FLOOR, high: isWide ? 200 : FLOOR + HEIGHT, isFlipped: /\.(raw|r16)$/i.test(file.name) })
    found.value = { picture, name: file.name }
  })
}

function spanOf({ values }: HeightPicture) {
  let low = 1
  let high = 0
  for (const value of values) {
    if (value < low) low = value
    if (value > high) high = value
  }
  return { low, high }
}

const levels = computed(() => found.value && spanOf(found.value.picture))
const heightAt = (level: number) => Math.round(range.low + level * (range.high - range.low))

/** What will be land and what will be sea. */
watch([canvas, range, found], () => {
  const context = canvas.value?.getContext('2d')
  if (!context || !found.value) return
  const { picture: { width, height, values } } = found.value
  const side = context.canvas.width
  const image = context.createImageData(side, side)
  const at = (x: number, y: number) => {
    const row = Math.round((Math.min(side - 1, Math.max(0, y)) / (side - 1)) * (height - 1))
    return range.low + values[(range.isFlipped ? height - 1 - row : row) * width + Math.round((Math.min(side - 1, Math.max(0, x)) / (side - 1)) * (width - 1))] * (range.high - range.low)
  }
  const metres = editor.document.value!.size / side
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const here = at(x, y)
      const light = Math.max(0.35, Math.min(1.5, 1 + ((at(x + 1, y) - at(x - 1, y) + at(x, y + 1) - at(x, y - 1)) / metres) * 0.7))
      const deep = Math.min(1, -here / 60)
      const high = Math.min(1, here / 200)
      const color = here < 0 ? [70 - deep * 45, 120 - deep * 65, 165 - deep * 75] : [118 + high * 92, 138 + high * 62, 84 + high * 108]
      image.data.set([color[0] * light, color[1] * light, color[2] * light, 255], (y * side + x) * 4)
    }
  }
  context.putImageData(image, 0, 0)
}, { flush: 'post' })

const use = () => attempt('Making the land', async () => {
  const document = editor.document.value!
  const { height } = document.grids
  const data = await fitHeights(found.value!.picture, height.res, { ...range })
  if (document !== editor.document.value) return
  document.edit('Import heights', () => {
    const whole = wholeOf(height)
    document.touch('height', whole)
    height.data.set(data)
    document.touched('height', whole)
    const half = document.size / 2
    const all = { x0: -half, z0: -half, x1: half, z1: half }
    if (movesObjects.value) carryObjects(document, all)
    if (movesCoast.value) moveCoast(document, all)
  })
  found.value = null
})
</script>

<template>
  <section>
    <h3>Height map</h3>
    <p v-if="!found" class="note">Take the land to World Machine, Gaea, Photoshop or Unity and back. For only a part of the map, use a picture as a stamp in Shape.</p>
    <template v-if="!found">
      <button type="button" class="button small main" :disabled="!!busy" title="A PNG, or a RAW file with 16 bits" @click="input!.click()"><FileUp :size="15" /> Import</button>
      <div class="two">
      <button type="button" class="button small" :disabled="!!busy" title="A gray picture with 16 bits. Black is 500 m below the sea, white 500 m above it" @click="save(false)"><FileDown :size="15" /> Export PNG</button>
      <button type="button" class="button small" :disabled="!!busy" title="Plain numbers with 16 bits for Unity, from the south to the north. The lowest is 500 m below the sea, the highest 500 m above it" @click="save(true)"><FileDown :size="15" /> Export RAW</button>
      </div>
    </template>
    <input ref="input" type="file" accept=".png,.raw,.r16,.jpg,.jpeg,.webp" hidden @change="pick" />
    <template v-if="found && levels">
      <div class="found">
        <canvas ref="canvas" width="96" height="96" role="img" aria-label="The land from the file, seen from above" />
        <p class="note"><b>{{ found.name }}</b><br />{{ found.picture.width }} × {{ found.picture.height }}<br />From {{ heightAt(levels.low) }} m to {{ heightAt(levels.high) }} m. The sea is at 0.</p>
      </div>
      <p v-if="found.picture.isCoarse" class="note">This picture only has 256 heights. The steps between them are smoothed.</p>
      <p v-if="found.picture.width !== found.picture.height" class="note">It isn’t square, so it gets stretched.</p>
      <RangeField v-model="range.low" label="Black is at" :min="-500" :max="500" unit="m" />
      <RangeField v-model="range.high" label="White is at" :min="-500" :max="500" unit="m" />
      <label class="check" title="Some programs begin in the south"><input v-model="range.isFlipped" type="checkbox" /> North is down</label>
      <label class="check" title="What stands on the ground goes up and down with it"><input v-model="movesObjects" type="checkbox" /> Move objects too</label>
      <label class="check" title="New sea gets Ocean topology and new land loses it. The game has no water without it"><input v-model="movesCoast" type="checkbox" /> Move the coast too</label>
      <div class="row">
        <button type="button" class="button small primary" :disabled="!!busy" @click="use">Replace the land</button>
        <button type="button" class="button small" :disabled="!!busy" @click="found = null">Cancel</button>
      </div>
    </template>
    <p v-if="busy" class="note" role="status">{{ busy }}</p>
    <p v-if="problem" class="note problem" role="alert">{{ problem }}</p>
  </section>
</template>

<style scoped>
.found {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 9px;
}

.found b {
  color: var(--text);
  overflow-wrap: anywhere;
}

canvas {
  width: 96px;
  height: 96px;
}
</style>
