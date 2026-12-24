<script setup lang="ts">
import { Box, Search, Star } from '@lucide/vue'
import { computed, inject, nextTick, ref, useTemplateRef, watch } from 'vue'
import { search } from '../../asset-explorer/search'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { editorKey } from '../editor'
import { type CustomPrefab, customPrefabs, readCustomPrefabs } from '../model/custom-prefabs'
import { favourites, recent } from '../model/favourites'
import { readableName } from '../model/prefabs'

/** Type a few letters, Enter, and it is in your hand. */
const props = defineProps<{ thumbnails: Thumbnails | null }>()
const editor = inject(editorKey)!
const { quick, placeable } = editor
void readCustomPrefabs()

interface Found {
  id: string
  name: string
  note: string
  what: string | CustomPrefab
  picture: string | null
  isMarked: boolean
}

/** More than anyone reads. Another letter finds the rest. */
const MOST = 40
const root = useTemplateRef('root')
const input = useTemplateRef('input')
const query = ref('')
const at = ref(0)
const pictures = ref<Record<string, string>>({})

const paths = computed(() => {
  if (!quick.value) return []
  const known = new Set(placeable.value)
  if (!query.value.trim()) return [...new Set([...recent.value, ...favourites.value])].filter((x) => known.has(x)).slice(0, MOST)
  const found = search(placeable.value, query.value).slice(0, 400)
  // What somebody uses comes before what nobody ever placed.
  const often = new Set([...favourites.value, ...recent.value])
  return [...found.filter((x) => often.has(x)), ...found.filter((x) => !often.has(x))].slice(0, MOST)
})
const found = computed<Found[]>(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  const own = quick.value?.use === 'replace' || !words.length ? [] : customPrefabs.value.filter((x) => words.every((w) => x.name.toLowerCase().includes(w)))
  return [
    ...own.map((x) => ({ id: x.id, name: x.name, note: `Your own, ${x.objects.length === 1 ? '1 object' : `${x.objects.length} objects`}`, what: x, picture: null, isMarked: false })),
    ...paths.value.map((x) => ({ id: x, name: readableName(x), note: x.split('/').slice(1, -1).join(' / '), what: x, picture: pictures.value[x] ?? null, isMarked: favourites.value.includes(x) })),
  ]
})
const title = computed(() => (quick.value?.use === 'replace' ? 'Replace the selection with' : quick.value?.use === 'mix' ? 'Scatter it with the others' : quick.value?.at ? 'Place it here' : 'Place a prefab'))

watch(query, () => (at.value = 0))
watch(quick, async (value) => {
  if (!value) return
  query.value = ''
  at.value = 0
  await nextTick()
  input.value?.focus()
})
watch([paths, () => props.thumbnails], ([list, thumbnails], _, onCleanup) => {
  if (!thumbnails) return
  let isOld = false
  const asked = list.filter((x) => !pictures.value[x]).map((path) => {
    const one = thumbnails.ask('prefab', path)
    void one.url.then((url) => url && !isOld && (pictures.value[path] = url))
    return one
  })
  onCleanup(() => {
    isOld = true
    for (const { cancel } of asked) cancel()
  })
})

async function step(by: number) {
  if (!found.value.length) return
  at.value = (at.value + by + found.value.length) % found.value.length
  await nextTick()
  root.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
}

function pick({ what }: Found) {
  const { value } = quick
  quick.value = null
  if (value?.use === 'replace') return typeof what === 'string' ? editor.replaceWith(what) : undefined
  if (value?.use === 'mix') return editor.addToMix(what)
  editor.place.isScatter = false
  editor.take(what)
  if (!value?.at) return void (editor.tool.value = 'place')
  const keys = editor.placeHere(value.at)
  Object.assign(editor.place, { path: '', custom: null })
  editor.tool.value = 'select'
  editor.select(keys)
}

const leave = (event: FocusEvent) => !root.value?.contains(event.relatedTarget as Node | null) && (quick.value = null)
</script>

<template>
  <div v-if="quick" ref="root" class="quick" role="dialog" :aria-label="title" tabindex="-1" @focusout="leave" @keydown.esc.prevent.stop="quick = null">
    <label class="ask"><Search :size="14" /><input ref="input" v-model="query" type="text" role="combobox" aria-expanded="true" aria-controls="quick-found" :aria-label="title" :placeholder="title" autocomplete="off" spellcheck="false" @keydown.down.prevent.stop="step(1)" @keydown.up.prevent.stop="step(-1)" @keydown.enter.prevent.stop="found[at] && pick(found[at])" /></label>
    <ul v-if="found.length" id="quick-found" role="listbox">
      <li v-for="(x, i) in found" :key="x.id" role="option" :aria-selected="i === at" :title="typeof x.what === 'string' ? x.what : ''" @pointermove="at = i" @pointerdown.prevent="pick(x)">
        <img v-if="x.picture" :src="x.picture" alt="" /><span v-else class="none"><Box :size="14" /></span>
        <b>{{ x.name }}</b><small>{{ x.note }}</small><Star v-if="x.isMarked" class="marked" :size="11" />
      </li>
    </ul>
    <p v-else>{{ query ? 'No prefab has that in its path.' : 'Type a part of its name, such as “barrel”. Up and down go through the list, Enter picks.' }}</p>
  </div>
</template>

<style scoped>
.quick {
  position: absolute;
  z-index: 70;
  top: 12%;
  display: grid;
  width: min(460px, calc(100% - 24px));
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: 3px;
  outline: none;
  background: var(--panel);
  box-shadow: 0 14px 40px rgb(0 0 0 / 0.55);
  transform: translateX(-50%);
}

.ask {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  color: var(--faint);
}

.ask:focus-within {
  box-shadow: inset 0 -1px var(--ember);
}

.ask input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: none;
  color: var(--text);
  font-size: 13.5px;
}

ul {
  max-height: 336px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

li {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 27px;
  padding: 0 8px 0 4px;
  border-radius: 2px;
  cursor: pointer;
  white-space: nowrap;
}

li[aria-selected='true'] {
  background: var(--picked);
}

img,
.none {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 24px;
  color: var(--line-strong);
  object-fit: contain;
}

b {
  flex: none;
  max-width: 60%;
  overflow: hidden;
  font-weight: 560;
  text-overflow: ellipsis;
}

small {
  flex: 1;
  overflow: hidden;
  color: var(--faint);
  font-size: 11.5px;
  text-align: right;
  text-overflow: ellipsis;
}

.marked {
  flex: none;
  color: #ffd54a;
  fill: currentcolor;
}

p {
  padding: 8px 12px 11px;
  color: var(--muted);
  line-height: 1.45;
}
</style>
