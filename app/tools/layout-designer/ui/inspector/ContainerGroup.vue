<script setup lang="ts">
import { computed } from 'vue'
import { DEFAULT_BAR_SIZE, type ContainerElement, type ContainerLayout, type ScrollStyle } from '../../model/elements/container'
import { childrenOf, dataSources, rectOf } from '../../state/document'
import { showPane } from '../../state/dock'
import { update } from '../../state/edit'
import { addDataSource, setRepeat } from '../../state/sources'
import CheckInput from './CheckInput.vue'
import ColorField from './ColorField.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'

const props = defineProps<{ element: ContainerElement }>()

const layout = computed(() => props.element.props.layout ?? null)
const lists = computed(() => dataSources.value.filter((x) => x.kind === 'list'))

function setLayout(isOn: boolean) {
  // Starts with the size of the first child, so turning it on doesn't change how things look.
  const first = childrenOf(props.element.id)[0]
  const rect = first && rectOf(first.id)
  const start: ContainerLayout = { direction: 'vertical', itemsPerLine: 1, itemWidth: Math.round(rect?.w ?? 120), itemHeight: Math.round(rect?.h ?? 32), gapX: 8, gapY: 8, padding: 0 }
  update(props.element.id, { props: { layout: isOn ? start : null } })
}

const patch = (values: Partial<ContainerLayout>) => layout.value && update(props.element.id, { props: { layout: { ...layout.value, ...values } } })

const style = computed<ScrollStyle>(() => layout.value?.scrollStyle ?? {})
const setStyle = (values: ScrollStyle) => patch({ scrollStyle: { ...style.value, ...values } })

function addList() {
  setRepeat(props.element.id, addDataSource('list').id)
  showPane('dataSources')
}
</script>

<template>
  <InspectorGroup v-if="!element.modifiers?.stack" title="Container">
    <CheckInput :value="!!layout" label="Line up what is inside" hint="In a grid where everything has the same size. The order comes from the element list." @change="setLayout" />
    <template v-if="layout">
      <FieldRow label="Direction">
        <SelectInput
          :value="layout.direction"
          :options="[
            { value: 'vertical', label: 'Top to bottom' },
            { value: 'horizontal', label: 'Left to right' },
          ]"
          @change="patch({ direction: $event })"
        />
      </FieldRow>
      <FieldRow :label="layout.direction === 'vertical' ? 'Per row' : 'Per column'"><NumberInput :value="layout.itemsPerLine" :min="1" @change="patch({ itemsPerLine: Math.round($event) })" /></FieldRow>
      <FieldRow label="Item size" plain>
        <NumberInput :value="layout.itemWidth" :min="1" label="Item width" @change="patch({ itemWidth: Math.round($event) })" />
        <NumberInput :value="layout.itemHeight" :min="1" label="Item height" @change="patch({ itemHeight: Math.round($event) })" />
      </FieldRow>
      <FieldRow label="Gaps" plain>
        <NumberInput :value="layout.gapX" :min="0" label="Gap sideways" @change="patch({ gapX: Math.round($event) })" />
        <NumberInput :value="layout.gapY" :min="0" label="Gap up and down" @change="patch({ gapY: Math.round($event) })" />
      </FieldRow>
      <FieldRow label="Edge"><NumberInput :value="layout.padding" :min="0" label="Room at the edge" @change="patch({ padding: Math.round($event) })" /></FieldRow>
      <FieldRow label="Scrolling">
        <SelectInput
          :value="layout.scroll ?? ''"
          :options="[
            { value: '', label: 'Off' },
            { value: 'vertical', label: 'Up and down' },
            { value: 'horizontal', label: 'Sideways' },
            { value: 'both', label: 'Both' },
          ]"
          @change="patch({ scroll: $event || null })"
        />
      </FieldRow>
      <CheckInput v-if="!layout.scroll" :value="!!layout.isLive" label="The game lines them up too" hint="Closes the gap when the plugin hides or removes one." @change="patch({ isLive: $event || undefined })" />
      <template v-else>
        <FieldRow label="Wheel" hint="How far one turn of the mouse wheel goes."><NumberInput :value="style.sensitivity ?? 1" :min="0" @change="setStyle({ sensitivity: $event > 0 && $event !== 1 ? $event : undefined })" /></FieldRow>
        <CheckInput :value="!!style.inertia" label="Keeps going after a drag" @change="setStyle({ inertia: $event || undefined })" />
        <CheckInput :value="!!style.elastic" label="Gives a little at the end" @change="setStyle({ elastic: $event || undefined })" />
        <FieldRow label="Bar" hint="How wide it is. 0 for none."><NumberInput :value="style.barSize ?? DEFAULT_BAR_SIZE" :min="0" @change="setStyle({ barSize: $event === DEFAULT_BAR_SIZE ? undefined : $event })" /></FieldRow>
        <CheckInput v-if="style.barSize !== 0" :value="!!(style.handleColor || style.trackColor)" label="Colors for the bar" @change="setStyle($event ? { handleColor: { r: 0.75, g: 0.75, b: 0.75, a: 0.6 }, trackColor: { r: 0, g: 0, b: 0, a: 0.3 } } : { handleColor: undefined, trackColor: undefined })" />
        <template v-if="style.barSize !== 0 && style.handleColor && style.trackColor">
          <ColorField label="Bar" :value="style.handleColor" @change="setStyle({ handleColor: $event })" />
          <ColorField label="Behind it" :value="style.trackColor" @change="setStyle({ trackColor: $event })" />
        </template>
      </template>
      <FieldRow v-if="lists.length" label="Repeat for" hint="Draws the first thing inside once for every row of a list.">
        <SelectInput :value="element.repeat?.source ?? ''" :options="[{ value: '', label: 'Nothing' }, ...lists.map((x) => ({ value: x.id, label: `${x.name}, ${x.items.length} rows` }))]" @change="setRepeat(element.id, $event || null)" />
      </FieldRow>
      <div v-else class="offer">
        <button type="button" class="button small" @click="addList">Repeat for a list</button>
        <small>Adds a list you can fill in, and draws the first thing inside once for every row.</small>
      </div>
    </template>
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
