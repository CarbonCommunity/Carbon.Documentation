<script setup lang="ts">
import { Clock, Download, FolderOpen, Search, Star, Trash2, Upload, UserRound } from '@lucide/vue'
import { computed, inject, ref, useTemplateRef } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { search } from '../../asset-explorer/search'
import type { RustFiles } from '../../rust-files/use-rust-files'
import { dragPrefab } from './drag-prefab'
import PrefabGrid from './PrefabGrid.vue'
import { downloadText } from '../../lib/download'
import { editorKey } from '../editor'
import { favourites, recent, toggleFavourite } from '../model/favourites'
import { KINDS } from '../model/kinds'
import { type CustomPrefab, customPrefabs, exportCustomPrefab, importCustomPrefab, readCustomPrefabs, removeCustomPrefab } from '../model/custom-prefabs'

defineProps<{ thumbnails: Thumbnails | null; files: RustFiles }>()
const emit = defineEmits<{ open: [] }>()
const editor = inject(editorKey)!
const { place, prefabs } = editor
void readCustomPrefabs()

const tab = ref<'game' | 'favourites' | 'recent' | 'own'>('game')
const kind = ref(0)
const query = ref('')
const known = computed(() => new Set(editor.placeable.value))
const listed = computed(() => {
  if (tab.value === 'favourites') return favourites.value.filter((x) => known.value.has(x))
  if (tab.value === 'recent') return recent.value.filter((x) => known.value.has(x))
  return editor.placeable.value.filter(KINDS[kind.value].has)
})
const found = computed(() => search(listed.value, query.value))
/** What is in the hand, or all that is scattered together. */
const chosen = computed(() => new Set(place.isScatter ? place.mix.map((x) => x.path) : [place.path]))
const isOwnChosen = (x: CustomPrefab) => (place.isScatter ? place.mix.some((y) => y.custom?.id === x.id) : place.custom?.id === x.id)

const marked = computed(() => new Set(favourites.value))
const ownFound = computed(() => customPrefabs.value.filter((x) => x.name.toLowerCase().includes(query.value.trim().toLowerCase())))

const SHELVES = ['own', 'favourites', 'recent'] as const
function pickKind(index: number) {
  tab.value = index < 0 ? SHELVES[-index - 1] : 'game'
  if (index >= 0) kind.value = index
}

const input = useTemplateRef('input')
const problem = ref('')

async function importFiles() {
  problem.value = ''
  for (const file of input.value?.files ?? []) {
    try {
      importCustomPrefab(await file.text())
    } catch (ex) {
      problem.value = (ex as Error).message
    }
  }
  input.value!.value = ''
}

const save = (x: CustomPrefab) => downloadText(`${x.name}.json`, exportCustomPrefab(x), 'application/json')
function remove(x: CustomPrefab) {
  if (place.custom?.id === x.id) place.custom = null
  removeCustomPrefab(x.id)
}
</script>

<template>
  <div class="library">
    <nav aria-label="Kinds of prefabs">
      <button v-for="(x, i) in KINDS" :key="x.name" type="button" :aria-pressed="tab === 'game' && kind === i" @click="(tab = 'game'), (kind = i)"><component :is="x.icon" :size="13" /><span>{{ x.name }}</span></button>
      <button type="button" class="mine" :aria-pressed="tab === 'favourites'" title="Point at a prefab and click its star to keep it here" @click="tab = 'favourites'"><Star :size="13" /><span>Favourites</span><small v-if="favourites.length">{{ favourites.length }}</small></button>
      <button type="button" :aria-pressed="tab === 'recent'" @click="tab = 'recent'"><Clock :size="13" /><span>Used last</span></button>
      <button type="button" :aria-pressed="tab === 'own'" @click="tab = 'own'"><UserRound :size="13" /><span>Your own</span><small v-if="customPrefabs.length">{{ customPrefabs.length }}</small></button>
    </nav>
    <div class="shelf">
      <div class="bar">
        <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search prefabs" aria-label="Search prefabs" /></div>
        <select class="field narrow" aria-label="Kind" :value="tab === 'game' ? kind : -SHELVES.indexOf(tab) - 1" @change="pickKind(Number(($event.target as HTMLSelectElement).value))"><option v-for="(x, i) in KINDS" :key="x.name" :value="i">{{ x.name }}</option><option :value="-2">Favourites</option><option :value="-3">Used last</option><option :value="-1">Your own</option></select>
        <template v-if="tab === 'own'">
          <button type="button" class="button small" title="Add prefabs somebody shared" @click="input?.click()"><Upload :size="13" /> Import</button>
          <input ref="input" type="file" accept=".json" multiple hidden @change="importFiles" />
        </template>
        <small v-else-if="prefabs.isKnown.value" class="count">{{ found.length.toLocaleString('en-US') }}</small>
      </div>
      <template v-if="tab !== 'own'">
        <div v-if="!prefabs.isKnown.value" class="empty"><p>{{ files.library.value || files.step.value ? 'Reading Rust’s prefabs' : 'Everything Rust has can be placed here: monuments, buildings, rocks, trees. The editor reads them from the folder Rust is installed in.' }}</p><button v-if="!files.library.value && !files.step.value" type="button" class="button small primary" @click="emit('open')"><FolderOpen :size="13" /> Open Rust’s folder</button></div>
        <PrefabGrid v-else-if="found.length" :paths="found" :chosen="chosen" :marked="marked" :thumbnails="thumbnails" @choose="editor.choose" @mark="toggleFavourite" @grab="(path, event) => dragPrefab(event, editor, () => editor.take(path))" />
        <div v-else-if="tab !== 'game' && !query" class="empty"><p>{{ tab === 'recent' ? 'What you place shows up here.' : 'Point at a prefab and click its star. Those you mark are kept here, for every map.' }}</p></div>
        <div v-else class="empty"><p>No prefab here has that in its path.</p><button type="button" class="button small" @click="(query = tab === 'game' ? '' : query), (kind = 0), (tab = 'game')">{{ tab === 'game' ? 'Show all' : 'Search all prefabs' }}</button></div>
      </template>
      <template v-else>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div v-if="!customPrefabs.length" class="empty"><p>Select some objects on the map and choose “Save as prefab”. They show up here, ready to be placed on any map.</p></div>
        <ul v-else class="own">
          <li v-for="x in ownFound" :key="x.id">
            <button type="button" :aria-pressed="isOwnChosen(x)" @click="editor.choose(x)" @pointerdown="dragPrefab($event, editor, () => editor.take(x))"><strong>{{ x.name }}</strong><span>{{ x.objects.length }} {{ x.objects.length === 1 ? 'object' : 'objects' }}</span></button>
            <button type="button" class="icon" :aria-label="`Download ${x.name}`" title="Download, to share it" @click="save(x)"><Download :size="14" /></button>
            <button type="button" class="icon" :aria-label="`Delete ${x.name}`" title="Delete" @click="remove(x)"><Trash2 :size="14" /></button>
          </li>
        </ul>
      </template>
    </div>
  </div>
</template>

<style scoped>
.library {
  display: flex;
  height: 100%;
}

nav {
  display: grid;
  flex: none;
  align-content: start;
  width: 158px;
  padding: 2px 4px 4px;
  overflow-y: auto;
  border-right: 1px solid var(--edge);
  scrollbar-width: none;
}

nav button {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 21px;
  padding: 0 7px;
  border-radius: 2px;
  color: var(--muted);
  text-align: left;
  white-space: nowrap;
}

nav button:hover {
  color: var(--text);
  background: var(--raised);
}

nav button[aria-pressed='true'] {
  background: var(--picked);
  color: var(--text);
}

nav svg {
  flex: none;
  color: var(--folder);
}

nav span {
  flex: 1;
}

nav small,
.count {
  color: var(--faint);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.mine {
  margin-top: 5px;
}

.shelf {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  padding: 2px 6px 0;
}

.bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.search {
  position: relative;
  flex: 1;
  min-width: 0;
  max-width: 340px;
}

.count {
  margin-left: auto;
}

.search svg {
  position: absolute;
  top: 5px;
  left: 7px;
  color: var(--faint);
}

.search input.field.field.field {
  padding-left: 25px;
}

.narrow {
  display: none;
}

/* In a narrow window the kinds become a list to pick from. */
@container (max-width: 460px) {
  nav {
    display: none;
  }

  .narrow {
    display: block;
    flex: 1;
    min-width: 0;
  }

  .count {
    display: none;
  }
}

.empty {
  display: grid;
  gap: 9px;
  justify-items: center;
  max-width: 330px;
  margin: auto;
  padding: 12px;
  color: var(--muted);
  text-align: center;
}

.own {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 4px;
  align-content: start;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.own li {
  display: flex;
  align-items: center;
}

.own li > button:first-child {
  display: grid;
  flex: 1;
  padding: 4px 8px;
  border-radius: 2px;
  background: var(--well);
  line-height: 1.35;
  text-align: left;
  user-select: none;
}

.own li > button:first-child:hover {
  background: var(--raised);
}

.own li > button[aria-pressed='true'] {
  background: var(--picked);
}

.own span {
  color: var(--faint);
  font-size: 11.5px;
}
</style>
