<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { CountdownElement } from '../../model/elements/countdown'
import type { InputElement } from '../../model/elements/input'
import { DEFAULT_TEXT_FONT, fontDef, TEXT_ALIGNS, TEXT_FONTS, type TextAlign, type TextElement } from '../../model/types'
import { byId, dataSources } from '../../state/document'
import { textEditSignal, update } from '../../state/edit'
import { repeatSourceOf, setBinding, setItemBinding } from '../../state/sources'
import CheckInput from './CheckInput.vue'
import ColorField from './ColorField.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'
import TextInput from './TextInput.vue'

const props = defineProps<{ element: TextElement | InputElement | CountdownElement }>()

const set = (patch: Record<string, unknown>) => update(props.element.id, { props: patch })
const LABELS = { text: 'Text', input: 'Starts with', countdown: 'Text' }

const isInInput = computed(() => !!props.element.parentId && byId.value.get(props.element.parentId)?.type === 'input')

// ---------- Where the text comes from ----------

/** Columns and sources are both in one list, so columns get a mark. */
const COLUMN = 'column:'
const list = computed(() => repeatSourceOf(props.element.id))
const sources = computed(() => [
  ...dataSources.value.filter((x) => x.kind === 'text').map((x) => ({ value: x.id, label: x.name })),
  ...(list.value?.columns.filter((x) => x.kind === 'text') ?? []).map((x) => ({ value: COLUMN + x.key, label: `${x.key} of each row` })),
])
const source = computed(() => (props.element.itemBindings?.text ? COLUMN + props.element.itemBindings.text : (props.element.bindings?.text ?? '')))

function setSource(value: string) {
  const isColumn = value.startsWith(COLUMN)
  setBinding(props.element.id, 'text', isColumn ? null : value || null)
  setItemBinding(props.element.id, 'text', isColumn ? value.slice(COLUMN.length) : null)
}

// ---------- More than one line ----------

const choice = ref<{ id: string; isLong: boolean } | null>(null)
const isLong = computed(() => props.element.type === 'text' && (choice.value?.id === props.element.id ? choice.value.isLong : props.element.props.text.includes('\n')))

function setLong(value: boolean) {
  choice.value = { id: props.element.id, isLong: value }
  if (!value) set({ text: props.element.props.text.replace(/\s*\n+\s*/g, ' ') })
}

const field = ref<InstanceType<typeof TextInput> | null>(null)
watch(
  textEditSignal,
  async () => {
    await nextTick()
    field.value?.focus()
  },
  { flush: 'post' }
)

const alignName = (align: TextAlign) => align.replace(/(?!^)([A-Z])/, ' $1').toLowerCase()
</script>

<template>
  <InspectorGroup title="Text">
    <FieldRow v-if="element.type === 'text' && sources.length" label="Comes from"><SelectInput :value="source" :options="[{ value: '', label: 'What I type here' }, ...sources]" @change="setSource" /></FieldRow>
    <FieldRow v-if="!source" :label="LABELS[element.type]" :hint="element.type === 'countdown' ? '%TIME_LEFT% becomes the time that is left.' : undefined"><TextInput ref="field" :value="element.props.text" :lines="isLong ? 3 : undefined" @change="set({ text: $event })" /></FieldRow>
    <CheckInput v-if="element.type === 'text' && !source" :value="isLong" label="More than one line" @change="setLong" />
    <CheckInput v-if="element.type === 'text'" :value="!!element.props.overflow" label="Lines can go past the box" hint="Off leaves out the ones that don’t fit." @change="set({ overflow: $event || undefined })" />
    <CheckInput v-if="element.type === 'text' && isInInput" :value="!!element.modifiers?.placeholder" label="Only while nothing is typed" hint="Makes it the hint of the input." @change="update(element.id, { modifiers: { placeholder: $event } })" />
    <FieldRow label="Font" :hint="fontDef(element.props.font).isExact ? undefined : 'The game has this font, this page doesn’t. The canvas shows a similar one.'">
      <SelectInput :value="element.props.font ?? DEFAULT_TEXT_FONT" :options="TEXT_FONTS.map((x) => ({ value: x.id, label: x.label }))" @change="set({ font: $event })" />
    </FieldRow>
    <FieldRow label="Size" plain>
      <input type="range" min="4" max="64" aria-label="Font size" :value="element.props.fontSize" @input="set({ fontSize: ($event.target as HTMLInputElement).valueAsNumber })" />
      <div class="amount"><NumberInput :value="element.props.fontSize" :min="1" label="Font size in pixels" @change="set({ fontSize: Math.round($event) })" /></div>
    </FieldRow>
    <FieldRow label="Position" plain>
      <div class="align">
        <button v-for="x in TEXT_ALIGNS" :key="x" type="button" :aria-label="`Text ${alignName(x)}`" :title="alignName(x)" :aria-pressed="element.props.align === x" @click="set({ align: x })" />
      </div>
    </FieldRow>
    <ColorField label="Color" :value="element.props.color" @change="set({ color: $event })" />
  </InspectorGroup>
</template>

<style scoped>
input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--ember-deep);
}

.amount {
  flex: none;
  width: 58px;
}

.align {
  display: grid;
  grid-template-columns: repeat(3, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.align button {
  display: grid;
  place-items: center;
  height: 21px;
}

.align button::after {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: var(--radius);
  background: var(--faint);
}

.align button:hover {
  background: var(--raised);
}

.align button[aria-pressed='true']::after {
  width: 12px;
  background: var(--ember);
}
</style>
