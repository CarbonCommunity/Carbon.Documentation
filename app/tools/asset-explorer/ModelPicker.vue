<script setup lang="ts">
import { nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import { modelsOf } from './animation-models'
import { folderOf, nameOf } from './kinds'
import { search } from './search'

/** The model an animation is shown on, and a way to have it on another one. */
const props = defineProps<{ catalog: Catalog; path: string }>()
const emit = defineEmits<{ pick: [path: string] }>()

const MOST = 40

const isOpen = ref(false)
const query = ref('')
const found = shallowRef<string[]>([])
const field = useTemplateRef('field')
let all: string[] = []

async function open() {
  isOpen.value = !isOpen.value
  if (!isOpen.value) return
  all = modelsOf(props.catalog)
  query.value = ''
  await nextTick()
  field.value?.focus()
}

watch(query, (text) => (found.value = text.trim() ? search(all, text).slice(0, MOST) : []))

function pick(path: string) {
  isOpen.value = false
  emit('pick', path)
}
</script>

<template>
  <div class="on">
    <p>
      <span v-if="path">Shown on <b :title="path">{{ nameOf(path) }}</b></span><span v-else>No model picked</span>
      <button type="button" class="button small" :aria-expanded="isOpen" @click="open">{{ isOpen ? 'Cancel' : path ? 'Change' : 'Pick a model' }}</button>
    </p>
    <div v-if="isOpen" class="picker" @keydown.esc.stop="isOpen = false">
      <input ref="field" v-model="query" type="text" class="field" spellcheck="false" autocomplete="off" aria-label="Search models and prefabs" placeholder="Try hazmat_suit, bear" />
      <ul v-if="found.length">
        <li v-for="x in found" :key="x"><button type="button" :title="x" @click="pick(x)"><b>{{ nameOf(x) }}</b><span>{{ folderOf(x) }}</span></button></li>
      </ul>
      <p v-else-if="query.trim()">No model or prefab is called that.</p>
    </div>
  </div>
</template>

<style scoped>
.on {
  padding: 8px 12px 8px 20px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}

.on > p {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  color: var(--muted);
}

.on > p > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

b {
  color: var(--text);
  font-weight: 540;
}

.picker {
  display: grid;
  gap: 8px;
  padding: 8px 8px 6px 0;
}

.picker > p {
  color: var(--faint);
}

ul {
  max-height: 220px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
}

li button {
  display: grid;
  width: 100%;
  padding: 5px 8px;
  border-radius: var(--radius);
  text-align: left;
}

li button:hover {
  background: var(--surface);
}

li b,
li span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

li span {
  color: var(--faint);
  font-size: 12px;
}
</style>
