<script setup lang="ts">
import { computed } from 'vue'
import type { InputElement } from '../../model/elements/input'
import { canvas, childrenOf } from '../../state/document'
import { addInputHint, update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: InputElement }>()
const set = (patch: Partial<InputElement['props']>) => update(props.element.id, { props: patch })

/** Layers that belong to one of the game’s own menus. */
const isInMenu = computed(() => ['Inventory', 'Crafting', 'Contacts', 'Clans', 'TechTree', 'Map', 'HudMenu'].includes(canvas.rootLayer))
const hasHint = computed(() => childrenOf(props.element.id).some((x) => x.modifiers?.placeholder))
</script>

<template>
  <InspectorGroup title="Input">
    <FieldRow label="Runs" hint="The console command, with what was typed added to it."><TextInput mono :value="element.props.command" placeholder="myplugin.setname" @change="set({ command: $event.trim() })" /></FieldRow>
    <FieldRow label="Characters" hint="How many can be typed. 0 is no limit."><NumberInput :value="element.props.charLimit" :min="0" @change="set({ charLimit: Math.round($event) })" /></FieldRow>
    <FieldRow label="Lines">
      <SelectInput
        :value="element.props.lines ?? ''"
        :options="[
          { value: '', label: 'One' },
          { value: 'submit', label: 'Many, Enter sends it' },
          { value: 'newline', label: 'Many, Enter is a new line' },
        ]"
        @change="set({ lines: $event || null })"
      />
    </FieldRow>
    <CheckInput :value="!!element.props.needsKeyboard" label="Take the keyboard while someone types" hint="Otherwise typing also moves the player." @change="set({ needsKeyboard: $event })" />
    <CheckInput v-if="isInMenu || element.props.hudMenuInput" :value="!!element.props.hudMenuInput" label="The same inside the game’s menus" hint="For interfaces on the inventory or crafting." @change="set({ hudMenuInput: $event || undefined })" />
    <CheckInput :value="!!element.props.autofocus" label="Ready to type in right away" @change="set({ autofocus: $event || undefined })" />
    <CheckInput :value="!!element.props.readOnly" label="Can only be read and copied" @change="set({ readOnly: $event || undefined })" />
    <CheckInput :value="element.props.password" label="Show dots instead of letters" @change="set({ password: $event })" />
    <CheckInput :value="element.props.isProtected" label="Protect the command" hint="Carbon gives it a random name, so players can’t run it from the console." @change="set({ isProtected: $event })" />
    <div v-if="!hasHint" class="offer">
      <button type="button" class="button small" @click="addInputHint(element.id)">Add a hint</button>
      <small>A text that shows while nothing is typed.</small>
    </div>
  </InspectorGroup>
</template>

<style scoped>
.offer {
  display: grid;
  justify-items: start;
  gap: 6px;
}

small {
  color: var(--faint);
  font-size: 12.5px;
}
</style>
