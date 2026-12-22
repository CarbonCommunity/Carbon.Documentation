<script setup lang="ts">
import type { InputElement } from '../../model/elements/input'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: InputElement }>()
const set = (patch: Partial<InputElement['props']>) => update(props.element.id, { props: patch })
</script>

<template>
  <InspectorGroup title="Input">
    <FieldRow label="Runs" hint="The console command, with what was typed added to it."><TextInput mono :value="element.props.command" placeholder="myplugin.setname" @change="set({ command: $event.trim() })" /></FieldRow>
    <FieldRow label="Characters" hint="How many can be typed. 0 is no limit."><NumberInput :value="element.props.charLimit" :min="0" @change="set({ charLimit: Math.round($event) })" /></FieldRow>
    <CheckInput :value="element.props.password" label="Show dots instead of letters" @change="set({ password: $event })" />
    <CheckInput :value="element.props.isProtected" label="Protect the command" hint="Carbon gives it a random name, so players can’t run it from the console." @change="set({ isProtected: $event })" />
    <p v-if="!element.modifiers?.keyboard">Typing also moves the player unless something in the interface has “Take the keyboard” on, under Behavior.</p>
  </InspectorGroup>
</template>

<style scoped>
p {
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}
</style>
