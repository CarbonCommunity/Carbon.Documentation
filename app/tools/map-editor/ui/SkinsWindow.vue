<script setup lang="ts">
import { LoaderCircle, Search, X } from '@lucide/vue'
import { inject, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import type { SkinList } from '../model/skins'

/** The skins on Steam's Workshop for one kind of item. Only in the app: Steam doesn't tell other websites. */
const props = defineProps<{ /** The items, by the names Steam has for them. */ types: string[]; chosen?: string }>()
const emit = defineEmits<{ choose: [id: string]; close: [] }>()

const { hasTool, isBrowsing } = inject(editorKey)!.skins

const SORTS = { accepted: 'In the game', trend: 'Popular now', mostrecent: 'Newest' }

const window = useTemplateRef('window')
const grid = useTemplateRef('grid')
const type = ref(props.types[0])
const sort = ref<keyof typeof SORTS>('accepted')
const text = ref('')
const list = shallowRef<SkinList['skins']>([])
const isLoading = ref(false)
const problem = ref('')
let page = 0
let pages = 1
let round = 0

async function more() {
  if (isLoading.value || page >= pages) return
  const mine = round
  isLoading.value = true
  problem.value = ''
  try {
    const response = await fetch(`/workshop/list?${new URLSearchParams({ type: type.value, sort: sort.value, text: text.value.trim(), page: String(page + 1) })}`)
    if (!response.ok) throw new Error(await response.text())
    const found = (await response.json()) as SkinList
    if (mine !== round) return
    page++
    pages = found.pages
    // Pages move on when someone publishes a skin meanwhile.
    const known = new Set(list.value.map((x) => x.id))
    list.value = [...list.value, ...found.skins.filter((x) => !known.has(x.id))]
  } catch (ex) {
    if (mine === round) problem.value = ex instanceof Error ? ex.message : String(ex)
  } finally {
    if (mine === round) isLoading.value = false
  }
}

function start() {
  round++
  page = 0
  pages = 1
  list.value = []
  isLoading.value = false
  if (grid.value) grid.value.scrollTop = 0
  void more()
}

function scrolled() {
  const { scrollTop, scrollHeight, clientHeight } = grid.value!
  if (scrollHeight - scrollTop - clientHeight < 400 && !problem.value) void more()
}

watch([type, sort], start)
watch(text, (_text, _old, stop) => {
  const timer = setTimeout(start, 400)
  stop(() => clearTimeout(timer))
})
onMounted(() => {
  window.value?.showModal()
  start()
})
onBeforeUnmount(() => (isBrowsing.value = false))
</script>

<template>
  <dialog ref="window" class="skins" aria-labelledby="skins-title" @close="emit('close')" @click.self="window?.close()">
    <header><h2 id="skins-title">Skins for {{ type }}</h2><button type="button" class="icon" title="Close (Esc)" aria-label="Close" @click="window?.close()"><X :size="14" /></button></header>
    <div class="bar">
      <label class="search"><Search :size="14" /><input v-model="text" type="search" placeholder="Search the Workshop" aria-label="Search the Workshop" autofocus /></label>
      <select v-if="types.length > 1" v-model="type" aria-label="Item"><option v-for="x in types" :key="x">{{ x }}</option></select>
      <select v-if="!text.trim()" v-model="sort" aria-label="Which skins"><option v-for="(name, x) in SORTS" :key="x" :value="x">{{ name }}</option></select>
    </div>
    <div ref="grid" class="grid" @scroll.passive="scrolled">
      <button v-for="x in list" :key="x.id" type="button" class="card" :aria-pressed="x.id === chosen" :title="x.name" @click="emit('choose', x.id)">
        <img v-if="x.picture" :src="x.picture" alt="" loading="lazy" /><span v-else class="empty" />
        <span class="name">{{ x.name }}</span>
      </button>
      <p v-if="isLoading" class="state" role="status"><LoaderCircle :size="14" class="spin" /> Loading skins…</p>
      <p v-else-if="problem" class="state" role="alert">{{ problem }} <button type="button" class="again" @click="more">Try again</button></p>
      <p v-else-if="!list.length" class="state">No skins found.</p>
    </div>
    <p v-if="!hasTool" class="first">The first skin you choose also gets SteamCMD, Steam’s own download tool. It takes 180 MB. You don’t have to sign in.</p>
  </dialog>
</template>

<style scoped>
.skins {
  display: flex;
  flex-direction: column;
  width: min(720px, calc(100vw - 24px));
  height: min(640px, calc(100dvh - 48px));
  margin: auto;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--surface);
  color: var(--text);
}

.skins::backdrop {
  background: rgb(0 0 0 / 0.45);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 7px 5px 12px;
}

h2 {
  font-size: 14px;
  font-weight: 640;
}

.bar {
  display: flex;
  gap: 4px;
  padding: 0 12px 9px;
  border-bottom: 1px solid var(--line);
}

.search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 0 8px;
  background: var(--well);
  color: var(--muted);
}

.search:focus-within {
  outline: 1px solid var(--ember);
}

.search input {
  flex: 1;
  min-width: 0;
  height: 28px;
  border: 0;
  outline: 0;
  background: none;
  color: var(--text);
}

select {
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 0;
  background: var(--well);
  color: var(--text);
}

.grid {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  align-content: start;
  gap: 4px;
  min-height: 0;
  padding: 9px 12px 12px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.card {
  display: block;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: var(--raised);
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.card:hover {
  background: var(--line-strong);
}

.card:focus-visible,
.card[aria-pressed='true'] {
  outline: 2px solid var(--ember);
  outline-offset: -2px;
}

.card img,
.empty {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
  background: var(--well);
}

.card[aria-pressed='true'] img {
  opacity: 0.85;
}

.name {
  display: block;
  padding: 4px 7px 5px;
  overflow: hidden;
  font-size: 12.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.state {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 18px 0;
  color: var(--muted);
}

.first {
  padding: 7px 12px 9px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 12.5px;
}

.again {
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  text-decoration: underline;
  cursor: pointer;
}

.spin {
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
