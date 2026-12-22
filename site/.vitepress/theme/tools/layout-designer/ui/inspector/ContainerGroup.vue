<script setup lang="ts">
import { computed } from 'vue'
import type { ContainerElement, ContainerLayout } from '../../model/elements/container'
import { childrenOf, dataSources, rectOf } from '../../state/document'
import { showPane } from '../../state/dock'
import { update } from '../../state/edit'
import { addDataSource, setRepeat } from '../../state/sources'
import CheckInput from './CheckInput.vue'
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

function addList() {
  setRepeat(props.element.id, addDataSource('list').id)
  showPane('dataSources')
}
</script>

<template>
  <InspectorGroup title="Container">
    <CheckInput :value="!!layout" label="Line up what is inside" hint="In a column, a row or a grid. The order comes from the element list." @change="setLayout" />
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
