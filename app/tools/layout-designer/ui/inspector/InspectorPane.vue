<script setup lang="ts">
import { computed } from 'vue'
import { descendantIds, elements, selected, selectedIds } from '../../state/document'
import { alignSelection, canGroup, duplicateSelected, groupSelection, removeSelected, reparent, selectionHasGroup, ungroupSelection, update } from '../../state/edit'
import BehaviorGroup from './BehaviorGroup.vue'
import ButtonGroup from './ButtonGroup.vue'
import CheckInput from './CheckInput.vue'
import ContainerGroup from './ContainerGroup.vue'
import CountdownGroup from './CountdownGroup.vue'
import EffectsGroup from './EffectsGroup.vue'
import FieldRow from './FieldRow.vue'
import FillGroup from './FillGroup.vue'
import InputGroup from './InputGroup.vue'
import PlacementGroup from './PlacementGroup.vue'
import SelectInput from './SelectInput.vue'
import StackGroup from './StackGroup.vue'
import TabsGroup from './TabsGroup.vue'
import TextGroup from './TextGroup.vue'
import TextInput from './TextInput.vue'

const ALIGN = [
  ['left', 'Left'],
  ['centerH', 'Middle'],
  ['right', 'Right'],
  ['top', 'Top'],
  ['centerV', 'Middle'],
  ['bottom', 'Bottom'],
] as const

/** Everything it can be put into, which isn't itself or something inside it. */
const parents = computed(() => {
  if (!selected.value) return []
  const inside = new Set([selected.value.id, ...descendantIds(selected.value.id)])
  return [{ value: '', label: 'The screen' }, ...elements.value.filter((x) => !inside.has(x.id)).map((x) => ({ value: x.id, label: x.name }))]
})
</script>

<template>
  <p v-if="!selectedIds.length" class="empty">Select something on the canvas or in the list to change it.</p>

  <div v-else-if="!selected" class="many">
    <p>{{ selectedIds.length }} elements selected. Drag them together, or move them with the arrow keys.</p>
    <div class="segments"><button v-for="[mode, label] in ALIGN.slice(0, 3)" :key="mode" type="button" :aria-label="`Align ${label.toLowerCase()}, sideways`" @click="alignSelection(mode)">{{ label }}</button></div>
    <div class="segments"><button v-for="[mode, label] in ALIGN.slice(3)" :key="mode" type="button" :aria-label="`Align ${label.toLowerCase()}, up and down`" @click="alignSelection(mode)">{{ label }}</button></div>
    <div class="actions">
      <button v-if="canGroup" type="button" class="button small" @click="groupSelection">Group</button>
      <button v-if="selectionHasGroup" type="button" class="button small" @click="ungroupSelection">Ungroup</button>
      <button type="button" class="button small" @click="duplicateSelected">Duplicate</button>
      <button type="button" class="button small danger" @click="removeSelected">Delete</button>
    </div>
  </div>

  <div v-else :key="selected.id">
    <div class="identity">
      <FieldRow label="Name"><TextInput :value="selected.name" @change="update(selected.id, { name: $event })" /></FieldRow>
      <FieldRow label="Inside"><SelectInput :value="selected.parentId ?? ''" :options="parents" @change="reparent(selected.id, $event || null)" /></FieldRow>
      <CheckInput v-if="selected.parentId" :value="!!selected.passthrough" label="Clicks go to its parent" hint="For captions. Alt and click still selects it." @change="update(selected.id, { passthrough: $event })" />
    </div>
    <TextGroup v-if="selected.type === 'text' || selected.type === 'input' || selected.type === 'countdown'" :element="selected" />
    <InputGroup v-if="selected.type === 'input'" :element="selected" />
    <CountdownGroup v-else-if="selected.type === 'countdown'" :element="selected" />
    <ButtonGroup v-else-if="selected.type === 'button'" :element="selected" />
    <ContainerGroup v-else-if="selected.type === 'container'" :element="selected" />
    <TabsGroup v-else-if="selected.type === 'tabs'" :element="selected" />
    <FillGroup v-else-if="selected.type === 'panel'" :element="selected" />
    <StackGroup :element="selected" />
    <PlacementGroup :element="selected" />
    <EffectsGroup :element="selected" />
    <BehaviorGroup :element="selected" />
  </div>
</template>

<style scoped>
.empty {
  padding: 14px;
  color: var(--muted);
  font-size: 14px;
}

.many {
  display: grid;
  justify-items: start;
  gap: 12px;
  padding: 14px;
  color: var(--muted);
  font-size: 14px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.identity {
  display: grid;
  gap: 9px;
  padding: 12px;
  border-bottom: 1px solid var(--line);
}
</style>
