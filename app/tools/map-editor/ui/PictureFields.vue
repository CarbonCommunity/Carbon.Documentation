<script setup lang="ts">
import { ImagePlus, LoaderCircle, Trash2 } from '@lucide/vue'
import { computed, inject, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { PrefabFacts } from '../../rust-files/catalog'
import { editorKey } from '../editor'
import { makePicture, type PictureFit, sourceOf, urlOf } from '../model/pictures'

/** The picture on a sign or frame, or on several of them at once. Shows nothing for anything else. */
type Size = NonNullable<PrefabFacts['pictures']>

const FITS: { id: PictureFit; name: string; about: string }[] = [
  { id: 'cover', name: 'Fill', about: 'Covers all of it. What sticks out is cut off' },
  { id: 'contain', name: 'Whole', about: 'All of the picture shows, with the sign around it' },
  { id: 'stretch', name: 'Stretch', about: 'Pulled into the shape of the sign' },
]
/** Different things selected at once whose files are looked into. */
const MOST_PREFABS = 40

const editor = inject(editorKey)!
const { selected, prefabs } = editor
const input = useTemplateRef('input')

/** By prefab. Null as long as not everything selected can have a picture. */
const sizes = shallowRef<Map<number, Size> | null>(null)
const ids = computed(() => [...new Set(selected.value.map((x) => x.prefab))].sort().join())
watch([ids, editor.client, prefabs.isKnown], async ([value]) => {
  sizes.value = null
  const wanted = value ? value.split(',').map(Number) : []
  if (!wanted.length || wanted.length > MOST_PREFABS) return
  const found = new Map<number, Size>()
  for (const id of wanted) {
    const path = prefabs.pathOf(id)
    const pictures = path && (await editor.factsOf(path))?.pictures
    if (!pictures) return
    found.set(id, pictures)
  }
  if (ids.value === value) sizes.value = found
}, { immediate: true })

const first = computed(() => sizes.value?.get(selected.value[0]?.prefab) ?? null)
const count = computed(() => (sizes.value ? Math.min(...[...sizes.value.values()].map((x) => x.count)) : 0))
/** Neon signs go through several pictures. */
const place = ref(0)
watch(ids, () => (place.value = 0))

const shown = computed(() => {
  void editor.document.value?.revision.value
  const [object] = selected.value
  return (object && editor.optionsOf(object.key)?.pictures) ?? []
})
const picture = computed(() => shown.value[place.value] ?? null)
const source = computed(() => (picture.value ? sourceOf(picture.value) : undefined))
const fit = ref<PictureFit>('cover')
watch(source, (value) => value && (fit.value = value.fit), { immediate: true })

const isBusy = ref(false)
const isOver = ref(false)
const problem = ref('')
watch(ids, () => (problem.value = ''))

async function put(file: Blob | null) {
  const { value: document } = editor.document
  const { value: known } = sizes
  if (!document || !known || isBusy.value) return
  problem.value = ''
  isBusy.value = true
  const objects = selected.value
  const at = place.value
  try {
    // Signs of the same size get the same one, which is in the map only once.
    const made = new Map<string, string>()
    for (const size of file ? known.values() : []) {
      const name = `${size.width}x${size.height}`
      if (!made.has(name)) made.set(name, await makePicture(file!, size, fit.value))
    }
    if (editor.document.value !== document) return
    // Some may be gone by now.
    editor.setPictures(objects.map((x) => x.key), at, (key) => {
      const size = known.get(document.objects.get(key)!.prefab)!
      return { picture: made.get(`${size.width}x${size.height}`) ?? null, count: size.count }
    })
  } catch {
    problem.value = 'This file can’t be opened as a picture. PNG, JPG and WebP work.'
  } finally {
    isBusy.value = false
  }
}

function takeFile() {
  const file = input.value?.files?.[0]
  if (file) void put(file)
  if (input.value) input.value.value = ''
}

function drop(event: DragEvent) {
  isOver.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void put(file)
}

function setFit(value: PictureFit) {
  fit.value = value
  if (source.value) void put(source.value.file)
}
</script>

<template>
  <section v-if="first">
    <h3>{{ selected.length > 1 ? `Picture on all ${selected.length.toLocaleString('en-US')}` : 'Picture' }}</h3>
    <div v-if="count > 1" class="segments" role="group" aria-label="Which picture">
      <button v-for="i in count" :key="i" type="button" :aria-pressed="place === i - 1" :aria-label="`Picture ${i}`" @click="place = i - 1">{{ i }}</button>
    </div>
    <button
      type="button" class="well" :class="{ over: isOver }" :title="picture ? 'Choose another picture' : 'Choose a picture'" :disabled="isBusy" :style="{ aspectRatio: `${first.width} / ${first.height}` }"
      @click="input?.click()" @dragenter.prevent="isOver = true" @dragover.prevent="isOver = true" @dragleave="isOver = false" @drop.prevent.stop="drop"
    >
      <img v-if="picture" :src="urlOf(picture)" alt="The picture on it" />
      <LoaderCircle v-if="isBusy" :size="18" class="spin" />
      <span v-else-if="!picture"><ImagePlus :size="18" /> Choose or drop</span>
    </button>
    <div class="segments" role="group" aria-label="How it fits">
      <button v-for="x in FITS" :key="x.id" type="button" :title="x.about" :aria-pressed="fit === x.id" :disabled="isBusy || (!!picture && !source)" @click="setFit(x.id)">{{ x.name }}</button>
    </div>
    <div v-if="picture" class="two">
      <button type="button" class="button small" :disabled="isBusy" @click="input?.click()"><ImagePlus :size="15" /> Replace</button>
      <button type="button" class="button small" :disabled="isBusy" @click="put(null)"><Trash2 :size="15" /> Remove</button>
    </div>
    <p v-if="problem" class="note" role="alert">{{ problem }}</p>
    <p class="note">{{ sizes!.size > 1 ? 'Each gets it in its own size.' : `The game shows it at ${first.width} × ${first.height} pixels.` }} Needs a Carbon server, where players can paint over it unless it’s Locked.</p>
    <input ref="input" type="file" accept="image/*" hidden @change="takeFile" />
  </section>
</template>

<style scoped>
.well {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  max-height: 180px;
  min-height: 44px;
  overflow: hidden;
  background: var(--well);
  color: var(--muted);
}

.well:hover,
.well.over {
  background: var(--hover);
  color: #fff;
}

.well.over {
  box-shadow: inset 0 0 0 2px var(--ember-deep);
}

.well img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.well span {
  display: flex;
  align-items: center;
  gap: 7px;
}

.spin {
  position: relative;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
