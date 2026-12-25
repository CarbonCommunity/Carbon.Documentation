<script setup lang="ts">
import { computed } from 'vue'
import { hasOwnWish, SIZING } from '../../model/stack'
import type { DesignerElement, FitModifier, ItemSizing, StackModifier, TextAlign } from '../../model/types'
import { byId, isInStack } from '../../state/document'
import { setStack, update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'
import SelectInput from './SelectInput.vue'

const props = defineProps<{ element: DesignerElement }>()

const canStack = computed(() => props.element.type === 'container' || props.element.type === 'panel' || props.element.type === 'button')
const stack = computed(() => props.element.modifiers?.stack ?? null)
const fit = computed<FitModifier>(() => props.element.modifiers?.fit ?? {})

const patch = (values: Partial<StackModifier>) => stack.value && setStack(props.element.id, { ...stack.value, ...values })
const turnOn = (isOn: boolean) => setStack(props.element.id, isOn ? { direction: 'horizontal', gap: 8, padding: 8, align: 'UpperLeft', widths: 'keep', heights: 'keep' } : null)

function setFit(values: FitModifier) {
  const next = { ...fit.value, ...values }
  const used = { ...(next.width ? { width: true } : {}), ...(next.height ? { height: true } : {}) }
  update(props.element.id, { modifiers: { fit: Object.keys(used).length ? used : null } })
}

/** What sizes it already. A size of its own would fight with that. */
const around = computed(() => (isInStack(props.element) ? byId.value.get(props.element.parentId!)?.modifiers?.stack : undefined))
const canFit = computed(() => hasOwnWish(props.element))
const canFitWidth = computed(() => !around.value || !SIZING[around.value.widths].isSized)
const canFitHeight = computed(() => !around.value || !SIZING[around.value.heights].isSized)

const SIZES: { value: ItemSizing; label: string }[] = [
  { value: 'keep', label: 'As drawn' },
  { value: 'spread', label: 'As drawn, spread out' },
  { value: 'content', label: 'As large as the content' },
  { value: 'fill', label: 'Fill the room' },
]
const ALIGN: { value: TextAlign; label: string }[] = (['Upper', 'Middle', 'Lower'] as const).flatMap((v) =>
  (['Left', 'Center', 'Right'] as const).map((h) => ({ value: `${v}${h}` as TextAlign, label: `${{ Upper: 'Top', Middle: 'Middle', Lower: 'Bottom' }[v]}, ${{ Left: 'left', Center: 'center', Right: 'right' }[h]}` }))
)
</script>

<template>
  <InspectorGroup v-if="canStack || (canFit && (canFitWidth || canFitHeight))" title="Automatic layout" :closed="!stack && !fit.width && !fit.height">
    <CheckInput v-if="canStack" :value="!!stack" label="Row or column" hint="The game puts what is inside next to each other. Each keeps a size of its own. The order comes from the element list." @change="turnOn" />
    <template v-if="stack">
      <FieldRow label="Direction">
        <SelectInput
          :value="stack.direction"
          :options="[
            { value: 'horizontal', label: 'Row' },
            { value: 'vertical', label: 'Column' },
          ]"
          @change="patch({ direction: $event })"
        />
      </FieldRow>
      <FieldRow label="Widths"><SelectInput :value="stack.widths" :options="SIZES" @change="patch({ widths: $event })" /></FieldRow>
      <FieldRow label="Heights"><SelectInput :value="stack.heights" :options="SIZES" @change="patch({ heights: $event })" /></FieldRow>
      <FieldRow label="Held to"><SelectInput :value="stack.align" :options="ALIGN" @change="patch({ align: $event })" /></FieldRow>
      <FieldRow label="Gap"><NumberInput :value="stack.gap" @change="patch({ gap: Math.round($event) })" /></FieldRow>
      <FieldRow label="Edge"><NumberInput :value="stack.padding" :min="0" label="Room at the edge" @change="patch({ padding: Math.round($event) })" /></FieldRow>
    </template>
    <template v-if="canFit">
      <CheckInput v-if="canFitWidth" :value="!!fit.width" label="As wide as its content" hint="Grows from its middle." @change="setFit({ width: $event })" />
      <CheckInput v-if="canFitHeight" :value="!!fit.height" label="As tall as its content" @change="setFit({ height: $event })" />
      <p v-if="fit.width || fit.height || stack?.widths === 'content' || stack?.heights === 'content'" class="note">The game measures texts itself, so its sizes can be a few pixels off from the canvas.</p>
    </template>
  </InspectorGroup>
</template>

<style scoped>
.note {
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}
</style>
