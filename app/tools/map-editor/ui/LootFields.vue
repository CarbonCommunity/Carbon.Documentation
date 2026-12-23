<script setup lang="ts">
import { Copy, Plus, Trash2, X } from '@lucide/vue'
import { computed } from 'vue'
import ItemPicker from '../../layout-designer/ui/inspector/ItemPicker.vue'
import type { LootEntry, LootProfile } from '../model/logic'
import RangeField from './RangeField.vue'
import { useProfiles } from './use-profiles'

const SCRAP = -932201673
const { all, open, key, add, change, rename, remove, wearers, show } = useProfiles<LootProfile>('loot', () => ({ min: 1, max: 2, refreshMinutes: 15, stays: false, items: [{ item: SCRAP, min: 5, max: 10, weight: 10, blueprint: false }] }), 'Loot')

const total = computed(() => open.value!.items.reduce((sum, x) => sum + (x.item ? x.weight : 0), 0))
const share = (x: LootEntry) => (x.item && total.value ? x.weight / total.value : 0)

function set(index: number, by: Partial<LootEntry>, series = '') {
  change('Change loot', { items: open.value!.items.map((x, i) => (i === index ? { ...x, ...by } : x)) }, series && `${series}-${index}`)
}
const typed = (event: Event, least = 1) => Math.max(least, Math.round(Number((event.target as HTMLInputElement).value) || 0))
</script>

<template>
  <div class="fields">
    <div class="row">
      <button type="button" class="button small primary" @click="add()"><Plus :size="15" /> New loot</button>
      <button v-if="open" type="button" class="button small" @click="add(open)"><Copy :size="15" /> Copy</button>
      <button v-if="open" type="button" class="button small danger" @click="remove"><Trash2 :size="15" /> Delete</button>
    </div>
    <label v-if="all.length > 1" class="named">Loot
      <select class="field" :value="open?.key" @change="key = Number(($event.target as HTMLSelectElement).value)"><option v-for="x in all" :key="x.key" :value="x.key">{{ x.name }}</option></select>
    </label>
    <section v-if="open">
      <label class="named">Name <input class="field" :value="open.name" maxlength="40" @change="rename(($event.target as HTMLInputElement).value)" /></label>
      <p class="note">{{ wearers.length ? `${wearers.length} on the map ${wearers.length === 1 ? 'has' : 'have'} it.` : 'Select crates or barrels and pick it under Properties.' }} <button v-if="wearers.length" type="button" class="link" @click="show">Select them</button></p>
      <RangeField :model-value="open.min" label="Items at least" :min="0" :max="12" @update:model-value="(x) => change('Change loot', { min: x, max: Math.max(x, open!.max) }, 'min')" />
      <RangeField :model-value="open.max" label="Items at most" :min="1" :max="12" @update:model-value="(x) => change('Change loot', { max: x, min: Math.min(x, open!.min) }, 'max')" />
      <RangeField :model-value="open.refreshMinutes" label="New loot after" :min="1" :max="180" unit="min" @update:model-value="(x) => change('Change loot', { refreshMinutes: x }, 'refresh')" />
      <label class="check"><input type="checkbox" :checked="open.stays" @change="change('Change loot', { stays: ($event.target as HTMLInputElement).checked })" /> Crates stay when they’re empty</label>
    </section>
    <section v-if="open">
      <h3>What can be in it</h3>
      <div class="entries">
        <div v-for="(x, i) in open.items" :key="i" class="entry" :style="{ '--share': share(x) }">
          <div class="line">
            <ItemPicker :value="x.item" label="Item" @change="(item) => set(i, { item })" />
            <button type="button" class="icon" aria-label="Take it out" @click="change('Change loot', { items: open.items.filter((_, at) => at !== i) })"><X :size="14" /></button>
          </div>
          <div class="line">
            <input class="field" type="number" min="1" aria-label="Amount at least" :value="x.min" @change="set(i, { min: typed($event), max: Math.max(typed($event), x.max) })" /> to
            <input class="field" type="number" min="1" aria-label="Amount at most" :value="x.max" @change="set(i, { max: typed($event), min: Math.min(typed($event), x.min) })" />
            <span class="gap">chance</span>
            <input class="field" type="number" min="1" title="Compared to the other items" aria-label="Chance compared to the others" :value="x.weight" @change="set(i, { weight: typed($event) })" />
            <output>{{ Math.round(share(x) * 100) }}%</output>
          </div>
          <label class="check"><input type="checkbox" :checked="x.blueprint" @change="set(i, { blueprint: ($event.target as HTMLInputElement).checked })" /> Its blueprint</label>
        </div>
      </div>
      <button type="button" class="button small" @click="change('Add an item', { items: [...open.items, { item: 0, min: 1, max: 1, weight: 10, blueprint: false }] })"><Plus :size="15" /> Add an item</button>
    </section>
  </div>
</template>

<style scoped>
.link {
  text-decoration: underline;
}

.entries {
  display: grid;
  gap: 6px;
}

.entry {
  position: relative;
  display: grid;
  gap: 4px;
  padding: 5px 0 7px;
  border-bottom: 1px solid var(--line);
}

.line {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
}

.line .field {
  flex: 1 1 34px;
  width: 34px;
  min-width: 0;
  padding: 2px 5px;
  appearance: textfield;
}

.line .field::-webkit-inner-spin-button {
  display: none;
}

.line :deep(.picker input) {
  height: 25px;
  border-color: var(--line-strong);
  border-radius: 3px;
  background: var(--well);
}

.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--faint);
}

.icon:hover {
  color: var(--text);
}

.gap {
  margin-left: 6px;
}

output {
  width: 34px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

/* How much of the whole it is, on the line below it. */
.entry::after {
  position: absolute;
  bottom: -1px;
  left: 0;
  width: 100%;
  height: 1px;
  background: var(--ember);
  content: '';
  transform: scaleX(var(--share));
  transform-origin: left;
  transition: transform 0.2s;
}
</style>
