<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { AssetClient } from '../rust-files/client'
import { FontPainter, textOf } from './font-painter'
import FontCharacter from './FontCharacter.vue'
import { writing } from './look'
import { useCopy } from './use-copy'

/** A font writing whatever you type, and every character it has. */
const props = defineProps<{ path: string; client: AssetClient }>()
const emit = defineEmits<{ facts: [facts: [string, string][]] }>()

const PAGE = 160
const TEXT_COLOR: [number, number, number] = [237, 232, 226]

const stage = useTemplateRef('stage')
const canvas = useTemplateRef('canvas')
const painter = shallowRef<FontPainter | null>(null)
const problem = ref('')
const limit = ref(PAGE)
const copied = ref('')
const { isCopied, copy } = useCopy()
let observer: ResizeObserver | undefined
let isGone = false

const count = (value: number) => value.toLocaleString('en-US')
const codes = computed(() => painter.value?.shown ?? [])
const text = computed(() => writing.text || painter.value?.sample.text || '')
/** What was typed and this font can't write. */
const missing = computed(() => [...new Set([...writing.text].filter((x) => painter.value && !painter.value.has(x)))].join(' '))

function draw() {
  const width = (stage.value?.clientWidth ?? 0) - 40
  if (painter.value && canvas.value && width > 0) painter.value.paint(canvas.value, text.value, { size: writing.size, width, color: TEXT_COLOR })
}

function copyCharacter(code: number) {
  copied.value = textOf(code)
  copy(copied.value)
}

onMounted(async () => {
  observer = new ResizeObserver(draw)
  observer.observe(stage.value!)
  try {
    const found = await FontPainter.open(props.client, props.path)
    if (isGone) return found?.dispose()
    if (!found) {
      problem.value = 'This font can’t be shown here.'
      return
    }
    painter.value = found
    emit('facts', [
      ['Name', found.data.name],
      ['Characters', count(found.shown.length)],
      ['Stored as', found.data.file ? 'A font file' : 'A picture of its letters'],
      ...(found.atlasSize ? [['Picture', found.atlasSize] as [string, string]] : []),
    ])
  } catch (ex) {
    if (!isGone) problem.value = `It couldn’t be read. ${ex instanceof Error ? ex.message : ex}`
  }
})
watch([painter, text, () => writing.size], draw, { flush: 'post' })
onBeforeUnmount(() => {
  isGone = true
  observer?.disconnect()
  painter.value?.dispose()
})
</script>

<template>
  <div>
    <div ref="stage" class="stage">
      <p v-if="problem" role="alert">{{ problem }}</p>
      <p v-else-if="!painter" role="status">Loading</p>
      <canvas v-show="painter" ref="canvas" role="img" :aria-label="text" />
    </div>
    <div class="options">
      <input v-model="writing.text" type="text" class="field" spellcheck="false" autocomplete="off" aria-label="Text to write" placeholder="Type something to see it" />
      <label>Size <input v-model.number="writing.size" type="range" min="10" max="96" /> <output>{{ writing.size }}</output></label>
      <p v-if="missing">This font doesn’t have {{ missing }}</p>
    </div>
    <section v-if="painter && codes.length" class="characters" aria-label="Characters">
      <p role="status">{{ isCopied ? `Copied ${copied}` : 'Click a character to copy it' }}</p>
      <div class="table">
        <FontCharacter v-for="code in codes.slice(0, limit)" :key="code" :painter="painter" :code="code" @click="copyCharacter(code)" />
      </div>
      <button v-if="codes.length > limit" type="button" class="button small" @click="limit += PAGE * 2">Show more, {{ count(codes.length - limit) }} left</button>
    </section>
  </div>
</template>

<style scoped>
.stage {
  display: grid;
  align-content: center;
  min-height: 200px;
  max-height: 46dvh;
  padding: 56px 20px 24px;
  overflow: hidden auto;
  background: #1f1d1b;
  color: rgb(255 255 255 / 0.7);
  font-size: 13.5px;
  scrollbar-width: thin;
}

.stage canvas {
  width: 100%;
}

.options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  padding: 10px 20px;
  border-block: 1px solid var(--line);
  color: var(--muted);
  font-size: 13px;
}

.options .field {
  flex: 1 1 160px;
  min-width: 0;
  height: 34px;
}

.options label {
  display: inline-flex;
  gap: 8px;
  align-items: center;
}

.options output {
  min-width: 2ch;
  font-variant-numeric: tabular-nums;
}

.options p {
  flex-basis: 100%;
  color: var(--warn);
  overflow-wrap: anywhere;
}

input[type='range'] {
  width: 90px;
  accent-color: var(--ember);
}

.characters {
  display: grid;
  gap: 8px;
  padding: 12px 20px 16px;
  border-bottom: 1px solid var(--line);
  color: var(--faint);
  font-size: 13px;
}

.table {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
  max-height: 260px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  overflow-y: auto;
  scrollbar-width: thin;
}
</style>
