<script setup lang="ts">
import { computed } from 'vue'
import { hasGraphic } from '../../model/elements/modifiers'
import type { DesignerElement, DraggableModifier, ElementModifiers, TooltipModifier, Vec2 } from '../../model/types'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import ColorField from './ColorField.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: DesignerElement }>()

const modifiers = computed<ElementModifiers>(() => props.element.modifiers ?? {})
const set = (patch: { [K in keyof ElementModifiers]: ElementModifiers[K] | null }) => update(props.element.id, { modifiers: patch })
const setTooltip = (patch: Partial<TooltipModifier>) => set({ tooltip: { text: '', ...modifiers.value.tooltip, ...patch } })
function setTooltipOffset(patch: Partial<Vec2>) {
  const next = { x: 8, y: 8, ...modifiers.value.tooltip?.offset, ...patch }
  setTooltip({ offset: next.x === 8 && next.y === 8 ? undefined : next })
}
const setDraggable = (patch: Partial<DraggableModifier>) => set({ draggable: { ...modifiers.value.draggable, ...patch } })

const isUsed = computed(() => (['cursor', 'keyboard', 'tooltip', 'clickThrough', 'outline', 'draggable', 'slot'] as const).some((x) => modifiers.value[x]))
</script>

<template>
  <InspectorGroup title="Behavior" :closed="!isUsed">
    <CheckInput :value="!!modifiers.cursor" label="Free the mouse" hint="Players can’t click anything without it. One element in the interface is enough, usually the window." @change="set({ cursor: $event })" />
    <CheckInput :value="!!modifiers.keyboard" label="Take the keyboard" hint="Players can’t move while it is open. Inputs can do that by themselves, only while someone types." @change="set({ keyboard: $event })" />

    <template v-if="hasGraphic(element)">
      <CheckInput :value="!!modifiers.tooltip" label="Tooltip" hint="Shows a text while the mouse is on it." @change="set({ tooltip: $event ? { text: 'Tooltip' } : null })" />
      <template v-if="modifiers.tooltip">
        <FieldRow label="Says"><TextInput :value="modifiers.tooltip.text" :lines="2" @change="setTooltip({ text: $event })" /></FieldRow>
        <FieldRow label="Where">
          <SelectInput
            :value="modifiers.tooltip.position ?? 'Auto'"
            :options="[
              { value: 'Auto', label: 'Where there is room' },
              { value: 'Top', label: 'Above' },
              { value: 'TopLeft', label: 'Above, to the left' },
              { value: 'Bottom', label: 'Below' },
              { value: 'Left', label: 'Left' },
              { value: 'Right', label: 'Right' },
            ]"
            @change="setTooltip({ position: $event === 'Auto' ? undefined : $event })"
          />
        </FieldRow>
        <FieldRow label="Distance" hint="Sideways and up or down, in pixels. The game starts with 8 and 8." plain>
          <NumberInput :value="modifiers.tooltip.offset?.x ?? 8" label="Distance sideways" @change="setTooltipOffset({ x: $event })" />
          <NumberInput :value="modifiers.tooltip.offset?.y ?? 8" label="Distance up or down" @change="setTooltipOffset({ y: $event })" />
        </FieldRow>
        <CheckInput :value="!!modifiers.tooltip.fromMiddle" label="Counts from the middle" hint="Of the element, instead of its edge." @change="setTooltip({ fromMiddle: $event || undefined })" />
        <FieldRow label="Waits">
          <SelectInput
            :value="modifiers.tooltip.delay ?? 'Short'"
            :options="[
              { value: 'Short', label: 'A moment' },
              { value: 'Long', label: 'Longer' },
            ]"
            @change="setTooltip({ delay: $event === 'Short' ? undefined : $event })"
          />
        </FieldRow>
        <FieldRow label="Layer" hint="On top is for interfaces that would cover it.">
          <SelectInput
            :value="modifiers.tooltip.type ?? 'Default'"
            :options="[
              { value: 'Default', label: 'Normal' },
              { value: 'AlwaysOnTop', label: 'On top' },
              { value: 'AlwaysOnTopEmoji', label: 'On top, with emoji' },
            ]"
            @change="setTooltip({ type: $event === 'Default' ? undefined : $event })"
          />
        </FieldRow>
      </template>
      <CheckInput :value="!!modifiers.clickThrough" label="Clicks go through it" hint="For decoration in front of something that can be clicked." @change="set({ clickThrough: $event })" />
    </template>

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
      <CheckInput :value="modifiers.draggable.dropAnywhere !== false" label="Stays where it is dropped" hint="Off means it goes back unless it lands on a slot." @change="setDraggable({ dropAnywhere: $event })" />
      <CheckInput :value="!!modifiers.draggable.limitToParent" label="Not out of its parent" @change="setDraggable({ limitToParent: $event })" />
      <CheckInput :value="!!modifiers.draggable.keepOnTop" label="In front of everything after a drag" @change="setDraggable({ keepOnTop: $event || undefined })" />
      <CheckInput :value="!!modifiers.draggable.allowSwapping" label="Swaps with what is in the slot" @change="setDraggable({ allowSwapping: $event || undefined })" />
      <FieldRow label="Farthest" hint="Pixels it can be dragged away. 0 is no limit."><NumberInput :value="modifiers.draggable.maxDistance ?? 0" :min="0" @change="setDraggable({ maxDistance: $event > 0 ? $event : undefined })" /></FieldRow>
      <FieldRow label="Opacity" hint="In percent, while it is dragged."><NumberInput :value="Math.round((modifiers.draggable.dragAlpha ?? 1) * 100)" :min="0" :max="100" @change="setDraggable({ dragAlpha: $event < 100 ? $event / 100 : undefined })" /></FieldRow>
      <FieldRow label="Fits slots" hint="Only slots with the same word. Empty fits all."><TextInput :value="modifiers.draggable.filter ?? ''" @change="setDraggable({ filter: $event.trim() || undefined })" /></FieldRow>
    </template>

    <CheckInput :value="!!modifiers.slot" label="Things can be dropped on it" @change="set({ slot: $event ? {} : null })" />
    <FieldRow v-if="modifiers.slot" label="Takes" hint="Only things with the same word. Empty takes all."><TextInput :value="modifiers.slot.filter ?? ''" @change="set({ slot: { filter: $event.trim() || undefined } })" /></FieldRow>
  </InspectorGroup>
</template>
