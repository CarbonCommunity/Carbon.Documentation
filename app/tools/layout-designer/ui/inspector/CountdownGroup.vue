<script setup lang="ts">
import { formatTime, TIMER_FORMATS, type CountdownElement, type TimerFormat } from '../../model/elements/countdown'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: CountdownElement }>()
const set = (patch: Partial<CountdownElement['props']>) => update(props.element.id, { props: patch })

/** A bit more than a day, so that every part of the time shows. */
const EXAMPLE = 93784.56
const FORMATS = TIMER_FORMATS.map((value: TimerFormat) => ({ value, label: value === 'None' ? 'Seconds' : value === 'Custom' ? 'A .NET time format' : formatTime(EXAMPLE, value) }))
</script>

<template>
  <InspectorGroup title="Countdown">
    <FieldRow label="Counts" hint="From and to, in seconds." plain>
      <NumberInput :value="element.props.startTime" label="From" @change="set({ startTime: $event })" />
      <NumberInput :value="element.props.endTime" label="To" @change="set({ endTime: $event })" />
    </FieldRow>
    <FieldRow label="Step" hint="Seconds that go by with every tick."><NumberInput :value="element.props.step" :min="0" :step="0.1" @change="set({ step: $event })" /></FieldRow>
    <FieldRow label="Every" hint="Seconds between two ticks."><NumberInput :value="element.props.interval" :min="0" :step="0.1" @change="set({ interval: $event })" /></FieldRow>
    <FieldRow label="Written as" :hint="(element.props.format ?? 'None') === 'None' ? undefined : 'The examples are a day, 2 hours, 3 minutes and 4 seconds.'"><SelectInput :value="element.props.format ?? 'None'" :options="FORMATS" @change="set({ format: $event === 'None' ? undefined : $event, numberFormat: undefined })" /></FieldRow>
    <FieldRow v-if="!element.props.format || element.props.format === 'Custom'" label="Format" :hint="element.props.format ? 'Like hh\\:mm\\:ss. The canvas shows plain seconds.' : 'Like 0 or 0.0. The canvas shows plain seconds.'"><TextInput mono :value="element.props.numberFormat ?? ''" :placeholder="element.props.format ? 'hh\\:mm\\:ss' : '0.####'" @change="set({ numberFormat: $event.trim() || undefined })" /></FieldRow>
    <CheckInput :value="!!element.props.stays" label="Stays when it is over" hint="Off removes it at the end." @change="set({ stays: $event || undefined })" />
    <FieldRow label="Runs" hint="The console command when it is over. Can stay empty."><TextInput mono :value="element.props.command" @change="set({ command: $event.trim() })" /></FieldRow>
    <CheckInput v-if="element.props.command" :value="element.props.isProtected" label="Protect the command" hint="Carbon gives it a random name, so players can’t run it from the console." @change="set({ isProtected: $event })" />
  </InspectorGroup>
</template>
