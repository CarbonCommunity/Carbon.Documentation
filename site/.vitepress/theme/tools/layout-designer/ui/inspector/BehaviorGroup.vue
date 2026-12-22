<script setup lang="ts">
import { computed } from 'vue'
import type { DesignerElement, ElementModifiers } from '../../model/types'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import ColorField from './ColorField.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: DesignerElement }>()

const modifiers = computed<ElementModifiers>(() => props.element.modifiers ?? {})
const set = (patch: { [K in keyof ElementModifiers]: ElementModifiers[K] | null }) => update(props.element.id, { modifiers: patch })
</script>

<template>
  <InspectorGroup title="Behavior" :closed="!Object.values(modifiers).some(Boolean)">
    <CheckInput :value="!!modifiers.cursor" label="Free the mouse" hint="Players can’t click anything without it. One element in the interface is enough, usually the window." @change="set({ cursor: $event })" />
    <CheckInput :value="!!modifiers.keyboard" label="Take the keyboard" hint="For interfaces with an input. Players can’t move while it is open." @change="set({ keyboard: $event })" />

    <CheckInput :value="!!modifiers.outline" label="Outline or shadow" hint="Draws it a second time, a little to the side." @change="set({ outline: $event ? { color: { r: 0, g: 0, b: 0, a: 1 }, distance: { x: 1, y: -1 } } : null })" />
    <template v-if="modifiers.outline">
      <FieldRow label="Distance" plain>
        <NumberInput :value="modifiers.outline.distance.x" :step="0.5" label="Distance sideways" @change="set({ outline: { ...modifiers.outline!, distance: { ...modifiers.outline!.distance, x: $event } } })" />
        <NumberInput :value="modifiers.outline.distance.y" :step="0.5" label="Distance up" @change="set({ outline: { ...modifiers.outline!, distance: { ...modifiers.outline!.distance, y: $event } } })" />
      </FieldRow>
      <ColorField label="Outline" :value="modifiers.outline.color" @change="set({ outline: { ...modifiers.outline!, color: $event } })" />
      <CheckInput :value="!!modifiers.outline.useGraphicAlpha" label="As see-through as the element" @change="set({ outline: { ...modifiers.outline!, useGraphicAlpha: $event } })" />
    </template>

    <CheckInput :value="!!modifiers.draggable" label="Players can drag it" @change="set({ draggable: $event ? { dropAnywhere: true } : null })" />
    <template v-if="modifiers.draggable">
      <CheckInput :value="modifiers.draggable.dropAnywhere !== false" label="Stays where it is dropped" hint="Off means it goes back unless it lands on a slot." @change="set({ draggable: { ...modifiers.draggable!, dropAnywhere: $event } })" />
      <CheckInput :value="!!modifiers.draggable.limitToParent" label="Not out of its parent" @change="set({ draggable: { ...modifiers.draggable!, limitToParent: $event } })" />
      <FieldRow label="Fits slots" hint="Only slots with the same word. Empty fits all."><TextInput :value="modifiers.draggable.filter ?? ''" @change="set({ draggable: { ...modifiers.draggable!, filter: $event.trim() || undefined } })" /></FieldRow>
    </template>

    <CheckInput :value="!!modifiers.slot" label="Things can be dropped on it" @change="set({ slot: $event ? {} : null })" />
    <FieldRow v-if="modifiers.slot" label="Takes" hint="Only things with the same word. Empty takes all."><TextInput :value="modifiers.slot.filter ?? ''" @change="set({ slot: { filter: $event.trim() || undefined } })" /></FieldRow>
  </InspectorGroup>
</template>
