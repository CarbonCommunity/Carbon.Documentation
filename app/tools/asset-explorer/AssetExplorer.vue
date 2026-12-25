<script setup lang="ts">
import { FolderTree as FolderIcon, LayoutGrid, Grid3x3, Search, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { Catalog } from '../rust-files/catalog'
import FolderPicker from '../rust-files/FolderPicker.vue'
import { useRustFiles } from '../rust-files/use-rust-files'
import { HANDS } from './animation-models'
import { followAddress, openAsset, openFolder, openSection, place } from './address'
import AssetDetail from './AssetDetail.vue'
import AssetGrid from './AssetGrid.vue'
import FolderTree from './FolderTree.vue'
import { foldersOf } from './folders'
import { COLLECTIONS, infoOf, pathsOf, SECTIONS } from './kinds'
import { playerKey, usePlayer } from './player'
import { search, searchId } from './search'
import { Thumbnails } from './thumbnails'
import Welcome from './Welcome.vue'

followAddress()

const files = useRustFiles(30_000)
const { client, library, folder: opened } = files

const catalog = shallowRef<Catalog | null>(null)
const thumbnails = shallowRef<Thumbnails | null>(null)
const problem = ref('')

const query = ref('')
const collection = ref('')
const isLarge = ref(false)
const isTreeOpen = ref(false)
const field = useTemplateRef('field')
const grid = useTemplateRef('grid')

provide(playerKey, usePlayer(client))

function closeFiles() {
  thumbnails.value?.dispose()
  thumbnails.value = null
  catalog.value = null
}

async function readCatalog() {
  closeFiles()
  problem.value = ''
  const current = client.value
  if (!library.value || !current) return
  try {
    const found = await current.catalog()
    if (current !== client.value) return
    thumbnails.value = new Thumbnails(current)
    catalog.value = found
  } catch (ex) {
    if (current === client.value) problem.value = ex instanceof Error ? ex.message : String(ex)
  }
}

watch(library, readCatalog, { immediate: true })
onBeforeUnmount(closeFiles)

const lists = computed(() => catalog.value && Object.fromEntries(SECTIONS.map((x) => [x.id, pathsOf(catalog.value!, x.id)])))
const section = computed(() => infoOf(place.section))
const all = computed(() => lists.value?.[place.section] ?? [])
/** Only what an interface can use is sorted into collections. */
const collections = computed(() =>
  place.section === 'cui' ? COLLECTIONS.map((x) => ({ ...x, paths: all.value.filter(x.has) })).filter((x) => x.paths.length) : []
)
const chosen = computed(() => collections.value.find((x) => x.id === collection.value)?.paths ?? all.value)
const folders = computed(() => foldersOf(chosen.value))
const inFolder = computed(() => (place.folder ? chosen.value.filter((x) => x.startsWith(place.folder)) : chosen.value))
const shown = computed(() => {
  const found = search(inFolder.value, query.value)
  const text = query.value.trim()
  if (place.section !== 'prefab' || !/^\d{3,10}$/.test(text)) return found
  return [...new Set([...searchId(all.value, inFolder.value, text), ...found])]
})
/** The parts of the open folder, each with the address it leads to. */
const crumbs = computed(() => {
  const parts = place.folder.split('/').filter(Boolean)
  return parts.map((name, i) => ({ name, path: `${parts.slice(0, i + 1).join('/')}/` }))
})

watch(
  () => place.section,
  () => (collection.value = '')
)
// The first model takes a while, because it is looked up in a list that has to be read first. Who looks through clips will want one.
watch(
  () => place.section === 'animation' && catalog.value,
  (isWanted) => isWanted && void client.value?.prefab(HANDS).catch(() => {}),
  { immediate: true }
)
watch(shown, () => grid.value?.toStart(), { flush: 'post' })

const count = (value: number) => value.toLocaleString('en-US')

function pickCollection(id: string) {
  collection.value = collection.value === id ? '' : id
  if (place.folder) openFolder('')
}

function pickFolder(path: string) {
  openFolder(path === place.folder ? '' : path)
  isTreeOpen.value = false
}

function clearSearch() {
  query.value = ''
  field.value?.focus()
}

function everywhere() {
  collection.value = ''
  openFolder('')
}

async function close() {
  const { asset } = place
  openAsset('')
  await nextTick()
  grid.value?.focus(asset)
}

function onKey(event: KeyboardEvent) {
  const isTyping = event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))
  if (event.key === '/' && !isTyping && !event.ctrlKey && !event.metaKey && field.value) {
    event.preventDefault()
    // The site's own search listens for the same key.
    event.stopImmediatePropagation()
    field.value.select()
  }
}
onMounted(() => addEventListener('keydown', onKey, true))
onBeforeUnmount(() => removeEventListener('keydown', onKey, true))
</script>

<template>
  <Welcome v-if="!catalog || !thumbnails" :files="files" :problem="problem" @retry="readCatalog" />
  <div v-else class="explorer" :class="{ detailed: place.asset }">
    <h1 class="sr-only">Asset Explorer</h1>

    <aside class="side">
      <nav aria-label="Kinds of assets">
        <button
          v-for="x in SECTIONS"
          :key="x.id"
          type="button"
          class="section"
          :aria-current="x.id === place.section ? 'true' : undefined"
          :disabled="!lists![x.id].length"
          @click="openSection(x.id)"
        >
          <component :is="x.icon" :size="17" /> <span>{{ x.name }}</span> <small>{{ count(lists![x.id].length) }}</small>
        </button>
      </nav>
      <div class="tree" :class="{ open: isTreeOpen }">
        <FolderTree :key="place.section + collection" :folders="folders" :current="place.folder" @pick="pickFolder" />
      </div>
      <footer>
        <p><span>Reading</span> <b :title="opened">{{ opened }}</b></p>
        <FolderPicker :files="files" />
      </footer>
    </aside>

    <section class="main" :aria-label="section.name">
      <header>
        <div class="title">
          <h2>{{ section.name }}</h2>
          <p>{{ section.about }}</p>
        </div>
        <div class="tools">
          <button type="button" class="button small folders-button" :aria-expanded="isTreeOpen" @click="isTreeOpen = !isTreeOpen"><FolderIcon :size="15" /> Folders</button>
          <label class="search">
            <Search :size="16" />
            <input ref="field" v-model="query" type="text" class="field" spellcheck="false" autocomplete="off" :aria-label="`Search ${section.name}`" :placeholder="`Try ${section.example}`" @keydown.esc="query = ''" />
            <button v-if="query" type="button" aria-label="Clear the search" @click="clearSearch"><X :size="15" /></button>
            <kbd v-else>/</kbd>
          </label>
          <div v-if="!section.isList" class="segments" role="group" aria-label="Size">
            <button type="button" :aria-pressed="!isLarge" aria-label="Small" title="Small" @click="isLarge = false"><Grid3x3 :size="16" /></button>
            <button type="button" :aria-pressed="isLarge" aria-label="Large" title="Large" @click="isLarge = true"><LayoutGrid :size="16" /></button>
          </div>
        </div>
        <div v-if="collections.length" class="collections" role="group" aria-label="Collections">
          <button v-for="x in collections" :key="x.id" type="button" :aria-pressed="x.id === collection" @click="pickCollection(x.id)">
            {{ x.name }} <small>{{ count(x.paths.length) }}</small>
          </button>
        </div>
        <div class="where">
          <p v-if="crumbs.length" class="crumbs">
            <button type="button" @click="openFolder('')">All folders</button>
            <template v-for="x in crumbs" :key="x.path"><span aria-hidden="true">/</span><button type="button" @click="openFolder(x.path)">{{ x.name }}</button></template>
          </p>
          <p class="count" role="status">{{ count(shown.length) }} {{ shown.length === 1 ? 'asset' : 'assets' }}</p>
        </div>
      </header>

      <AssetGrid v-if="shown.length" ref="grid" :paths="shown" :section="section" :thumbnails="thumbnails" :selected="place.asset" :is-large="isLarge" @pick="openAsset" />
      <div v-else class="nothing">
        <p>Nothing here has “{{ query }}” in its path{{ place.section === 'prefab' ? ' or as its ID' : '' }}.</p>
        <button v-if="place.folder || collection" type="button" class="button small" @click="everywhere">Search all of {{ section.name }}</button>
      </div>
    </section>

    <AssetDetail v-if="place.asset" :key="place.section + place.asset" :path="place.asset" :section="place.section" :catalog="catalog" :client="client!" :thumbnails="thumbnails" @close="close" />
  </div>
</template>

<style scoped>
.explorer {
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr);
  height: calc(100dvh - var(--bar));
  overflow: hidden;
}

.explorer.detailed {
  grid-template-columns: 264px minmax(0, 1fr) minmax(360px, 27vw);
}

.side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--line);
  background: rgb(15 14 14 / 0.5);
}

nav {
  display: grid;
  gap: 1px;
  padding: 14px 10px;
}

.section {
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 36px;
  padding: 0 10px;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 14.5px;
  font-weight: 540;
  text-align: left;
  white-space: nowrap;
}

.section svg {
  flex: none;
}

.section small {
  margin-left: auto;
  color: var(--faint);
  font-size: 12.5px;
  font-weight: 440;
  font-variant-numeric: tabular-nums;
}

.section:hover:not(:disabled) {
  background: var(--surface);
  color: var(--text);
}

.section[aria-current] {
  background: var(--raised);
  color: var(--text);
}

.section[aria-current] svg {
  color: var(--ember);
}

.tree {
  flex: 1;
  min-height: 0;
  padding: 10px;
  border-top: 1px solid var(--line);
  overflow-y: auto;
  scrollbar-width: thin;
}

footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-top: 1px solid var(--line);
  font-size: 13px;
}

footer p {
  min-width: 0;
  overflow: hidden;
  color: var(--faint);
  text-overflow: ellipsis;
  white-space: nowrap;
}

footer b {
  color: var(--muted);
  font-weight: 560;
}

.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 14px 24px;
  padding: 18px 22px 12px;
}

h2 {
  font-size: 23px;
}

.title p {
  margin-top: 2px;
  color: var(--muted);
  font-size: 14.5px;
}

.tools {
  display: flex;
  align-items: center;
  gap: 10px;
}

.folders-button {
  display: none;
}

.search {
  position: relative;
  display: block;
  width: clamp(200px, 24vw, 340px);
}

.search > svg {
  position: absolute;
  top: 12px;
  left: 12px;
  color: var(--faint);
  pointer-events: none;
}

.search .field {
  padding: 0 38px 0 36px;
}

.search button,
.search kbd {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  color: var(--faint);
  font-size: 12px;
}

.search kbd {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  pointer-events: none;
}

.search button:hover {
  color: var(--text);
}

.segments > button {
  padding: 7px 9px;
}

.collections {
  display: flex;
  flex-wrap: wrap;
  grid-column: 1 / -1;
  gap: 7px;
}

.collections button {
  min-height: 32px;
  padding: 0 13px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 540;
  white-space: nowrap;
}

.collections small {
  margin-left: 3px;
  color: var(--faint);
  font-size: 12px;
  font-weight: 440;
}

.collections button:hover {
  border-color: var(--line-strong);
  color: var(--text);
}

.collections [aria-pressed='true'] {
  border-color: var(--ember-line);
  background: var(--ember-tint);
  color: var(--text);
}

.where {
  display: flex;
  grid-column: 1 / -1;
  gap: 16px;
  align-items: baseline;
  color: var(--faint);
  font-size: 13px;
}

.crumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.crumbs button {
  color: var(--muted);
}

.crumbs button:hover {
  color: var(--text);
  text-decoration: underline;
}

.count {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.nothing {
  display: grid;
  gap: 14px;
  place-content: center;
  place-items: center;
  flex: 1;
  padding: 24px;
  color: var(--muted);
  text-align: center;
  overflow-wrap: anywhere;
}

@media (max-width: 1240px) {
  .explorer,
  .explorer.detailed {
    grid-template-columns: 232px minmax(0, 1fr);
  }

  header {
    grid-template-columns: minmax(0, 1fr);
  }

  .search {
    flex: 1;
    width: auto;
  }
}

@media (max-width: 820px) {
  .explorer,
  .explorer.detailed {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }

  .side {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }

  nav {
    display: flex;
    padding: 8px 12px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .section {
    min-height: 40px;
  }

  .section small,
  footer {
    display: none;
  }

  .tree {
    display: none;
    flex: none;
    max-height: 46dvh;
  }

  .tree.open {
    display: block;
  }

  .folders-button {
    display: inline-flex;
    min-height: 40px;
  }

  header {
    gap: 12px;
    padding: 14px 16px 10px;
  }

  .title p,
  .search kbd {
    display: none;
  }

  .collections {
    flex-wrap: nowrap;
    margin: 0 -16px;
    padding: 0 16px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .collections button {
    flex: none;
    min-height: 36px;
  }
}
</style>
