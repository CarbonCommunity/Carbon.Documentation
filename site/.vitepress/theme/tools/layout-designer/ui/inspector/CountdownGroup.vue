<script setup lang="ts">
import type { CountdownElement } from '../../model/elements/countdown'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: CountdownElement }>()
const set = (patch: Partial<CountdownElement['props']>) => update(props.element.id, { props: patch })
</script>

<template>
  <InspectorGroup title="Countdown">
    <FieldRow label="Counts" hint="From and to, in seconds." plain>
      <NumberInput :value="element.props.startTime" label="From" @change="set({ startTime: $event })" />
      <NumberInput :value="element.props.endTime" label="To" @change="set({ endTime: $event })" />
    </FieldRow>
    <FieldRow label="Step" hint="Seconds that go by with every tick."><NumberInput :value="element.props.step" :min="0" :step="0.1" @change="set({ step: $event })" /></FieldRow>
    <FieldRow label="Every" hint="Seconds between two ticks. Only in Carbon’s code."><NumberInput :value="element.props.interval" :min="0" :step="0.1" @change="set({ interval: $event })" /></FieldRow>
    <FieldRow label="Runs" hint="The console command when it is over. Can stay empty."><TextInput mono :value="element.props.command" @change="set({ command: $event.trim() })" /></FieldRow>
    <CheckInput v-if="element.props.command" :value="element.props.isProtected" label="Protect the command" hint="Carbon gives it a random name, so players can’t run it from the console." @change="set({ isProtected: $event })" />
  </InspectorGroup>
</template>
