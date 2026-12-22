<script setup lang="ts">
import { computed } from 'vue'
import { CLOSE_ROOT, type ButtonElement } from '../../model/elements/button'
import { childrenOf, elements } from '../../state/document'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import ColorField from './ColorField.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: ButtonElement }>()

const set = (patch: Partial<ButtonElement['props']>) => update(props.element.id, { props: patch })
const views = computed(() => elements.value.filter((x) => x.type === 'tabs'))
const pages = computed(() => (props.element.props.tabSwitch ? childrenOf(props.element.props.tabSwitch.target) : []))
const others = computed(() => elements.value.filter((x) => x.id !== props.element.id))
</script>

<template>
  <InspectorGroup title="Button">
    <template v-if="!element.props.tabSwitch">
      <FieldRow label="Runs" hint="The console command a click runs. Can stay empty."><TextInput mono :value="element.props.command" placeholder="myplugin.buy" @change="set({ command: $event.trim() })" /></FieldRow>
      <CheckInput v-if="element.props.command" :value="element.props.isProtected" label="Protect the command" hint="Carbon gives it a random name, so players can’t run it from the console." @change="set({ isProtected: $event })" />
    </template>
    <FieldRow label="Closes" hint="Goes away on the player’s side right away, without asking the server.">
      <SelectInput :value="element.props.close ?? ''" :options="[{ value: '', label: 'Nothing' }, { value: CLOSE_ROOT, label: 'The whole interface' }, ...others.map((x) => ({ value: x.id, label: x.name }))]" @change="set({ close: $event || undefined })" />
    </FieldRow>
    <FieldRow v-if="views.length" label="Shows tab">
      <SelectInput :value="element.props.tabSwitch?.target ?? ''" :options="[{ value: '', label: 'None' }, ...views.map((x) => ({ value: x.id, label: x.name }))]" label="Tab view" @change="set({ tabSwitch: $event ? { target: $event, page: 0 } : null })" />
      <SelectInput v-if="element.props.tabSwitch" :value="String(element.props.tabSwitch.page)" :options="pages.map((x, i) => ({ value: String(i), label: x.name }))" label="Page" @change="set({ tabSwitch: { ...element.props.tabSwitch, page: Number($event) } })" />
    </FieldRow>
    <ColorField label="Color" :value="element.props.color" @change="set({ color: $event })" />
    <template v-if="element.props.tabSwitch">
      <CheckInput :value="!!element.props.activeColor" label="Another color while its page is open" @change="set({ activeColor: $event ? { r: 0.99, g: 0.35, b: 0.23, a: 1 } : null })" />
      <ColorField v-if="element.props.activeColor" label="While open" :value="element.props.activeColor" @change="set({ activeColor: $event })" />
    </template>
    <p>The caption is a text of its own. Double click it on the canvas to change it.</p>
  </InspectorGroup>
</template>

<style scoped>
p {
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}
</style>
