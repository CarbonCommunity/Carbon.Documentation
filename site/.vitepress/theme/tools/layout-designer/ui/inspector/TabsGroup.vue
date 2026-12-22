<script setup lang="ts">
import { computed } from 'vue'
import type { TabsElement } from '../../model/elements/tabs'
import { childrenOf } from '../../state/document'
import { addTabButton, addTabPage, update } from '../../state/edit'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: TabsElement }>()
const pages = computed(() => childrenOf(props.element.id))
</script>

<template>
  <InspectorGroup title="Tab view">
    <FieldRow label="Show here" hint="In the game the first page is open at the start."><SelectInput :value="String(element.props.activeTab)" :options="pages.map((x, i) => ({ value: String(i), label: x.name }))" @change="update(element.id, { props: { activeTab: Number($event) } })" /></FieldRow>
    <FieldRow label="Command" hint="What the tab buttons run, with the number of the page."><TextInput mono :value="element.props.command" @change="update(element.id, { props: { command: $event.trim() } })" /></FieldRow>
    <div>
      <button type="button" class="button small" @click="addTabPage(element.id)">Add a page</button>
      <button type="button" class="button small" @click="addTabButton(element.id)">Add a button</button>
    </div>
  </InspectorGroup>
</template>

<style scoped>
div {
  display: flex;
  gap: 8px;
}
</style>
