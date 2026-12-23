<script setup lang="ts">
import { ArrowDownToLine, Boxes, Copy, Crosshair, Group, Save, Trash2, Ungroup } from '@lucide/vue'
import { computed, inject, ref, watch } from 'vue'
import { editorKey } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { PrefabFacts } from '../../rust-files/catalog'
import { readableName } from '../model/prefabs'
import VectorField from './VectorField.vue'

const editor = inject(editorKey)!
const { selected, prefabs } = editor

const same = (key: 'position' | 'rotation' | 'scale') =>
  [0, 1, 2].map((i) => {
    const first = selected.value[0]?.[key][i]
    return selected.value.every((x) => Math.abs(x[key][i] - first) < 1e-3) ? first : null
  }) as [number | null, number | null, number | null]

function set(key: 'position' | 'rotation' | 'scale', axis: number, value: number) {
  editor.update('Change values', (x) => ({ [key]: x[key].map((v, i) => (i === axis ? value : v)) as Vec3 }))
}

const one = computed(() => (selected.value.length === 1 ? selected.value[0] : null))
const path = computed(() => (one.value ? prefabs.pathOf(one.value.prefab) : undefined))
const title = computed(() => (one.value ? (path.value ? readableName(path.value) : `Prefab ${one.value.prefab}`) : `${selected.value.length.toLocaleString('en-US')} objects`))
const isGroup = computed(() => selected.value.some((x) => x.group !== undefined))
const category = computed(() => (selected.value.every((x) => x.category === selected.value[0].category) ? selected.value[0]?.category ?? '' : ''))
const isMarker = computed(() => !!path.value?.includes('monument_marker'))

const facts = ref<PrefabFacts | null>(null)
watch(path, async (value) => {
  facts.value = null
  const found = value ? await editor.factsOf(value) : null
  if (path.value === value) facts.value = found
}, { immediate: true })
const options = computed(() => {
  void editor.document.value?.revision.value
  return one.value ? editor.optionsOf(one.value.key) : null
})
const isOn = computed(() => (options.value?.isOn === undefined ? '' : options.value.isOn ? 'on' : 'off'))
const isSpawned = computed(() => !!facts.value?.entity)

function option(change: Parameters<typeof editor.setOptions>[1]) {
  if (one.value) editor.setOptions([one.value.key], change, `options-${one.value.key}`)
}

const isNaming = ref(false)
const name = ref('')
function saveAs() {
  editor.saveAsPrefab(name.value.trim() || 'My prefab')
  isNaming.value = false
  name.value = ''
}
</script>

<template>
  <div class="panel-body">
    <template v-if="selected.length">
      <section>
        <h3>{{ title }}</h3>
        <p v-if="path" class="path">{{ path }}</p>
        <div class="row">
          <button type="button" class="button small" title="Duplicate (Ctrl D)" @click="editor.duplicate()"><Copy :size="15" /> Duplicate</button>
          <button type="button" class="button small" title="Drop to the ground (End)" @click="editor.drop()"><ArrowDownToLine :size="15" /> To ground</button>
          <button type="button" class="button small" title="Look at it (F)" @click="editor.focusSelection()"><Crosshair :size="15" /> Look at</button>
          <button type="button" class="button small danger" title="Delete (Del)" @click="editor.remove()"><Trash2 :size="15" /> Delete</button>
        </div>
      </section>
      <section class="values">
        <VectorField label="Position" :value="same('position')" @change="(axis, value) => set('position', axis, value)" />
        <VectorField label="Rotation" :value="same('rotation')" :step="15" @change="(axis, value) => set('rotation', axis, value)" />
        <VectorField label="Scale" :value="same('scale')" :step="0.1" @change="(axis, value) => set('scale', axis, value)" />
        <label class="named">{{ isMarker ? 'Name on the map' : 'Category' }}
          <input class="field" :value="category" :placeholder="category ? '' : 'mixed'" maxlength="60" @change="editor.update('Change category', () => ({ category: ($event.target as HTMLInputElement).value.trim() || 'Decor' }))" />
        </label>
      </section>

      <section v-if="isSpawned && one">
        <h3>On a Carbon server</h3>
        <label class="check"><input type="checkbox" :checked="options?.isInvincible" @change="option({ isInvincible: ($event.target as HTMLInputElement).checked || undefined })" /> Can’t be damaged</label>
        <label class="check"><input type="checkbox" :checked="options?.isLocked" @change="option({ isLocked: ($event.target as HTMLInputElement).checked || undefined })" /> Players can’t pick it up or rewire it</label>
        <label v-if="facts?.inputs" class="check"><input type="checkbox" :checked="options?.isPowered" @change="option({ isPowered: ($event.target as HTMLInputElement).checked || undefined })" /> Runs without power</label>
        <label class="named">Starts
          <select class="field" :value="isOn" @change="option({ isOn: ($event.target as HTMLSelectElement).value === '' ? undefined : ($event.target as HTMLSelectElement).value === 'on' })">
            <option value="">As the game has it</option>
            <option value="on">On, or open</option>
            <option value="off">Off, or closed</option>
          </select>
        </label>
        <label class="named">Door code
          <input class="field" :value="options?.code ?? ''" inputmode="numeric" maxlength="4" placeholder="No lock" pattern="[0-9]{4}" @change="option({ code: /^\d{4}$/.test(($event.target as HTMLInputElement).value) ? ($event.target as HTMLInputElement).value : undefined })" />
        </label>
        <label class="named">Skin ID
          <input class="field" :value="options?.skin ?? ''" inputmode="numeric" maxlength="20" placeholder="None" @change="option({ skin: ($event.target as HTMLInputElement).value.replace(/\D/g, '') || undefined })" />
        </label>
      </section>

      <section>
        <div class="row">
          <button v-if="selected.length > 1" type="button" class="button small" title="Select them together from now on (Ctrl G)" @click="editor.group()"><Group :size="15" /> Group</button>
          <button v-if="isGroup" type="button" class="button small" @click="editor.ungroup()"><Ungroup :size="15" /> Ungroup</button>
          <button type="button" class="button small" @click="editor.selectSame()"><Boxes :size="15" /> Select all like it</button>
          <button type="button" class="button small" @click="isNaming = !isNaming"><Save :size="15" /> Save as prefab</button>
        </div>
        <form v-if="isNaming" class="row" @submit.prevent="saveAs">
          <input v-model="name" class="field" placeholder="Name" aria-label="Name of the prefab" maxlength="60" autofocus />
          <button type="submit" class="button small primary">Save</button>
        </form>
      </section>
    </template>
    <p v-else class="note">Nothing is selected.</p>
  </div>
</template>

<style scoped>
.path {
  margin-bottom: 4px;
  color: var(--faint);
  font-family: var(--mono);
  font-size: 11px;
  line-height: 1.45;
  word-break: break-all;
}

.values {
  display: grid;
  gap: 8px;
}
</style>
