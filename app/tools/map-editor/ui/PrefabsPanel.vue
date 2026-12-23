<script setup lang="ts">
import { Download, FolderOpen, Search, Star, Trash2, Upload } from '@lucide/vue'
import { computed, inject, ref, useTemplateRef } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { search } from '../../asset-explorer/search'
import type { RustFiles } from '../../rust-files/use-rust-files'
import { dragPrefab } from './drag-prefab'
import PrefabGrid from './PrefabGrid.vue'
import { downloadText } from '../../lib/download'
import { editorKey } from '../editor'
import { KINDS } from '../model/kinds'
import { type CustomPrefab, customPrefabs, exportCustomPrefab, importCustomPrefab, readCustomPrefabs, removeCustomPrefab } from '../model/custom-prefabs'

defineProps<{ thumbnails: Thumbnails | null; files: RustFiles }>()
const emit = defineEmits<{ open: [] }>()
const editor = inject(editorKey)!
const { place, prefabs } = editor
void readCustomPrefabs()

/** What never belongs on a map. */
const USELESS = /^assets\/(content\/ui|bundled\/prefabs\/ui|bundled\/prefabs\/fx|content\/effects|prefabs\/(clothing|weapons?|player|misc\/.*viewmodel))|\.(viewmodel|worldmodel|item|guide|skinnable|gib)s?\.prefab$|_gibs?\.prefab$|\/fx\/|\/effects\//

const tab = ref<'game' | 'own'>('game')
const kind = ref(0)
const query = ref('')
const usable = computed(() => prefabs.paths.value.filter((x) => !USELESS.test(x)))
const found = computed(() => search(usable.value.filter(KINDS[kind.value].has), query.value))

const ownFound = computed(() => customPrefabs.value.filter((x) => x.name.toLowerCase().includes(query.value.trim().toLowerCase())))

function pickKind(index: number) {
  tab.value = index < 0 ? 'own' : 'game'
  if (index >= 0) kind.value = index
}

function choose(path: string) {
  const isChosen = place.path === path
  take(path)
  if (isChosen) place.path = ''
  editor.tool.value = 'place'
}

function take(path: string) {
  place.custom = null
  place.path = path
  place.category = KINDS[1].has(path) ? 'Monument' : /monument_marker/.test(path) ? 'New place' : 'Decor'
}

function chooseOwn(prefab: CustomPrefab) {
  place.path = ''
  place.custom = place.custom?.id === prefab.id ? null : prefab
  editor.tool.value = 'place'
}

function takeOwn(prefab: CustomPrefab) {
  place.path = ''
  place.custom = prefab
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
      <button type="button" class="mine" :aria-pressed="tab === 'own'" @click="tab = 'own'"><Star :size="13" /><span>Your own</span><small v-if="customPrefabs.length">{{ customPrefabs.length }}</small></button>
    </nav>
    <div class="shelf">
      <div class="bar">
        <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search prefabs" aria-label="Search prefabs" /></div>
        <select class="field narrow" aria-label="Kind" :value="tab === 'own' ? -1 : kind" @change="pickKind(Number(($event.target as HTMLSelectElement).value))"><option v-for="(x, i) in KINDS" :key="x.name" :value="i">{{ x.name }}</option><option :value="-1">Your own</option></select>
        <template v-if="tab === 'own'">
          <button type="button" class="button small" title="Add prefabs somebody shared" @click="input?.click()"><Upload :size="13" /> Import</button>
          <input ref="input" type="file" accept=".json" multiple hidden @change="importFiles" />
        </template>
        <small v-else-if="prefabs.isKnown.value" class="count">{{ found.length.toLocaleString('en-US') }}</small>
      </div>
      <template v-if="tab === 'game'">
        <div v-if="!prefabs.isKnown.value" class="empty"><p>{{ files.library.value || files.step.value ? 'Reading Rust’s prefabs' : 'Everything Rust has can be placed here: monuments, buildings, rocks, trees. The editor reads them from the folder Rust is installed in.' }}</p><button v-if="!files.library.value && !files.step.value" type="button" class="button small primary" @click="emit('open')"><FolderOpen :size="13" /> Open Rust’s folder</button></div>
        <PrefabGrid v-else-if="found.length" :paths="found" :chosen="place.path" :thumbnails="thumbnails" @choose="choose" @grab="(path, event) => dragPrefab(event, editor, () => take(path))" />
        <div v-else class="empty"><p>No prefab has that in its path.</p><button type="button" class="button small" @click="(query = ''), (kind = 0)">Show all</button></div>
      </template>
      <template v-else>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div v-if="!customPrefabs.length" class="empty"><p>Select some objects on the map and choose “Save as prefab”. They show up here, ready to be placed on any map.</p></div>
        <ul v-else class="own">
          <li v-for="x in ownFound" :key="x.id">
            <button type="button" :aria-pressed="place.custom?.id === x.id" @click="chooseOwn(x)" @pointerdown="dragPrefab($event, editor, () => takeOwn(x))"><strong>{{ x.name }}</strong><span>{{ x.objects.length }} {{ x.objects.length === 1 ? 'object' : 'objects' }}</span></button>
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
