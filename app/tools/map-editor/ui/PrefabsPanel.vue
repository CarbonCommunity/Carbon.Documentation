<script setup lang="ts">
import { Download, Search, Trash2, Upload } from '@lucide/vue'
import { computed, inject, ref, useTemplateRef } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import { search } from '../../asset-explorer/search'
import { dragPrefab } from './drag-prefab'
import PrefabGrid from './PrefabGrid.vue'
import { downloadText } from '../../lib/download'
import { editorKey } from '../editor'
import { type CustomPrefab, customPrefabs, exportCustomPrefab, importCustomPrefab, readCustomPrefabs, removeCustomPrefab } from '../model/custom-prefabs'

defineProps<{ thumbnails: Thumbnails | null }>()
const editor = inject(editorKey)!
const { place, prefabs } = editor
void readCustomPrefabs()

const KINDS: { name: string; category: string; has: (path: string) => boolean }[] = [
  { name: 'Everything', category: 'Decor', has: () => true },
  { name: 'Monuments', category: 'Monument', has: (x) => /\/autospawn\/monument\//.test(x) },
  { name: 'Buildings', category: 'Decor', has: (x) => /\/(building|structures?|compound|bunker|modding\/.*(building|wall|floor))/.test(x) },
  { name: 'Rocks and cliffs', category: 'Decor', has: (x) => /(rock|cliff|boulder|formation)/.test(x) },
  { name: 'Trees and plants', category: 'Decor', has: (x) => /(\/trees?\/|\/plants?\/|bush|\/resource\/.*(tree|log)|v3_[a-z]+_(forest|field|beach))/.test(x) },
  { name: 'Deployables', category: 'Decor', has: (x) => /\.deployed\.prefab$|\/deployable\//.test(x) },
  { name: 'Electricity', category: 'Decor', has: (x) => /\/(playerioents|io)\/|electric/.test(x) },
  { name: 'Loot and spawns', category: 'Decor', has: (x) => /(crate|barrel|loot|spawner|spawn_group)/.test(x) },
  { name: 'Volumes and markers', category: 'Decor', has: (x) => /volumes_and_triggers|monument_marker|prevent_building|safezone/.test(x) },
]
/** What never belongs on a map. */
const USELESS = /^assets\/(content\/ui|bundled\/prefabs\/ui|bundled\/prefabs\/fx|content\/effects|prefabs\/(clothing|weapons?|player|misc\/.*viewmodel))|\.(viewmodel|worldmodel|item|guide|skinnable|gib)s?\.prefab$|_gibs?\.prefab$|\/fx\/|\/effects\//

const tab = ref<'game' | 'own'>('game')
const kind = ref(0)
const query = ref('')
const usable = computed(() => prefabs.paths.value.filter((x) => !USELESS.test(x)))
const found = computed(() => search(usable.value.filter(KINDS[kind.value].has), query.value))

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
  <div class="panel-body library">
    <div class="segments wide" role="group" aria-label="Where from">
      <button type="button" :aria-pressed="tab === 'game'" @click="tab = 'game'">Rust’s prefabs</button>
      <button type="button" :aria-pressed="tab === 'own'" @click="tab = 'own'">Your own</button>
    </div>
    <template v-if="tab === 'game'">
      <p v-if="!prefabs.isKnown.value" class="note">Open Rust’s folder to see its prefabs. The button is in the top bar.</p>
      <template v-else>
        <div class="search"><Search :size="15" /><input v-model="query" class="field" type="search" placeholder="Search prefabs" aria-label="Search prefabs" /></div>
        <select v-model="kind" class="field" aria-label="Kind"><option v-for="(x, i) in KINDS" :key="x.name" :value="i">{{ x.name }}</option></select>
        <PrefabGrid v-if="found.length" :paths="found" :chosen="place.path" :thumbnails="thumbnails" @choose="choose" @grab="(path, event) => dragPrefab(event, editor, () => take(path))" />
        <p v-else class="note">No prefab has that in its path.</p>
      </template>
    </template>
    <template v-else>
      <p v-if="!customPrefabs.length" class="note">Select some objects on the map and choose “Save as prefab”. They show up here, ready to be placed on any map.</p>
      <ul v-else class="own">
        <li v-for="x in customPrefabs" :key="x.id">
          <button type="button" :aria-pressed="place.custom?.id === x.id" @click="chooseOwn(x)" @pointerdown="dragPrefab($event, editor, () => takeOwn(x))"><strong>{{ x.name }}</strong><span>{{ x.objects.length }} {{ x.objects.length === 1 ? 'object' : 'objects' }}</span></button>
          <button type="button" class="icon" :aria-label="`Download ${x.name}`" title="Download" @click="save(x)"><Download :size="15" /></button>
          <button type="button" class="icon" :aria-label="`Delete ${x.name}`" title="Delete" @click="remove(x)"><Trash2 :size="15" /></button>
        </li>
      </ul>
      <button type="button" class="button small" @click="input?.click()"><Upload :size="15" /> Import</button>
      <input ref="input" type="file" accept=".json" multiple hidden @change="importFiles" />
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    </template>
  </div>
</template>

<style scoped>
.search {
  position: relative;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 7px;
  color: var(--faint);
}

.search input.field.field.field {
  padding-left: 25px;
}

.library {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.library > * {
  flex: none;
}

.own {
  display: grid;
  gap: 6px;
  padding: 0;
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
  border: 1px solid transparent;
  border-radius: 3px;
  background: var(--well);
  text-align: left;
  line-height: 1.35;
  user-select: none;
}

.own li > button:first-child:hover {
  border-color: var(--line-strong);
}

.own li > button[aria-pressed='true'] {
  border-color: var(--ember);
  background: var(--ember-tint);
}

.own span {
  color: var(--faint);
  font-size: 11.5px;
}
</style>
