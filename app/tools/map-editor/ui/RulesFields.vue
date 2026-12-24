<script setup lang="ts">
import { MapPin } from '@lucide/vue'
import { computed, inject } from 'vue'
import { prefabId } from '../../server/protocol'
import { editorKey } from '../editor'
import { type MapRules, RULES } from '../model/logic'
import RangeField from './RangeField.vue'

const SPAWN_POINT = 'assets/bundled/prefabs/modding/volumes_and_triggers/spawn_point.prefab'
const TIMES: { id: Exclude<keyof MapRules, 'protect'>; name: string }[] = [
  { id: 'lootMinutes', name: 'Crates and barrels' },
  { id: 'resourceMinutes', name: 'Trees, ore, plants' },
  { id: 'junkPileMinutes', name: 'Junk piles' },
  { id: 'npcMinutes', name: 'NPCs and animals' },
  { id: 'vehicleMinutes', name: 'Vehicles' },
]

const editor = inject(editorKey)!
const item = computed(() => {
  void editor.document.value?.revision.value
  for (const x of editor.document.value?.logic.values() ?? []) if (x.kind === 'rules') return x
  return null
})
const rules = computed<MapRules>(() => item.value ?? RULES)
const spawnId = prefabId(SPAWN_POINT)
const spawns = computed(() => {
  void editor.document.value?.revision.value
  return [...(editor.document.value?.objects.values() ?? [])].filter((x) => x.prefab === spawnId).map((x) => x.key)
})

function set(change: Partial<MapRules>, series = '') {
  const document = editor.document.value!
  document.edit('Change rules', () => document.change('logic', [{ ...rules.value, key: item.value?.key ?? document.nextKey(), kind: 'rules', ...change }]), series)
}

function place() {
  Object.assign(editor.place, { path: SPAWN_POINT, custom: null, isScatter: false })
  editor.tool.value = 'place'
}
function show() {
  editor.tool.value = 'select'
  editor.select(spawns.value)
  editor.focusSelection()
}
</script>

<template>
  <div class="fields rules">
    <section>
      <h3>Comes back after</h3>
      <RangeField v-for="x in TIMES" :key="x.id" :model-value="rules[x.id]" :label="x.name" :min="0" :max="120" unit="min" @update:model-value="(value) => set({ [x.id]: value }, `rules-${x.id}`)" />
      <p class="note">Counted from when it was looted, destroyed or taken. At 0 it’s gone for good. What Rust itself spawns keeps its own times.</p>
    </section>
    <section>
      <label class="check"><input type="checkbox" :checked="rules.protect" @change="set({ protect: ($event.target as HTMLInputElement).checked })" /> Protect the rest</label>
      <p class="note">Doors, lights, furniture and other things you place don’t decay either, and nobody can pick them up.</p>
    </section>
    <section>
      <h3>Where players start</h3>
      <p class="note">{{ spawns.length ? `Players only start at the ${spawns.length === 1 ? 'spawn point' : `${spawns.length} spawn points`} on the map.` : 'Anywhere on the beaches. Place spawn points, and players only start there.' }}</p>
      <div class="two">
        <button type="button" class="button small" @click="place"><MapPin :size="15" /> Place spawn points</button>
        <button v-if="spawns.length" type="button" class="button small" @click="show">Select them</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.rules {
  --columns: 112px minmax(0, 1fr);
}
</style>
