<script setup lang="ts">
import { computed } from 'vue'
import { hasGraphic } from '../../model/elements/modifiers'
import type { DesignerElement, ElementModifiers, FadeModifier, GroupModifier } from '../../model/types'
import { childrenOf } from '../../state/document'
import { update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'

const props = defineProps<{ element: DesignerElement }>()

const modifiers = computed<ElementModifiers>(() => props.element.modifiers ?? {})
const set = (patch: { [K in keyof ElementModifiers]: ElementModifiers[K] | null }) => update(props.element.id, { modifiers: patch })

const isUsed = computed(() => (['rotation', 'fade', 'group', 'mask', 'hidden'] as const).some((x) => modifiers.value[x]))
const hasChildren = computed(() => childrenOf(props.element.id).length > 0)
const canMask = computed(() => props.element.type === 'panel' || props.element.type === 'button')

const alpha = computed(() => modifiers.value.group?.alpha ?? 1)

/** A group that changes nothing isn’t worth a component. */
function setGroup(patch: Partial<GroupModifier>) {
  const next = { alpha: 1, ...modifiers.value.group, ...patch }
  set({ group: next.alpha < 1 || next.clickThrough || next.disabled ? next : null })
}

function setFade(patch: FadeModifier) {
  const next = { ...modifiers.value.fade, ...patch }
  set({ fade: next.in || next.out ? next : null })
}
</script>

<template>
  <InspectorGroup title="Effects" :closed="!isUsed">
    <FieldRow label="Turn" :hint="hasChildren ? 'Degrees to the left. What is inside moves along but stays upright. Turn it too if it should lean.' : 'Degrees to the left.'"><NumberInput :value="modifiers.rotation ?? 0" :min="-360" :max="360" label="Turn in degrees" @change="set({ rotation: $event })" /></FieldRow>
    <FieldRow label="Opacity" hint="Of the element and everything inside it." plain>
      <input type="range" min="0" max="1" step="0.01" aria-label="Opacity with everything inside" :value="alpha" @input="setGroup({ alpha: ($event.target as HTMLInputElement).valueAsNumber })" />
      <div class="amount"><NumberInput :value="Math.round(alpha * 100)" :min="0" :max="100" label="Opacity in percent" @change="setGroup({ alpha: $event / 100 })" /></div>
    </FieldRow>
    <FieldRow v-if="hasGraphic(element)" label="Fade in" hint="Seconds. Only the element itself, so what is inside needs its own."><NumberInput :value="modifiers.fade?.in ?? 0" :min="0" :step="0.1" @change="setFade({ in: $event })" /></FieldRow>
    <FieldRow label="Fade out" hint="Seconds, when the plugin or a button removes it."><NumberInput :value="modifiers.fade?.out ?? 0" :min="0" :step="0.1" @change="setFade({ out: $event })" /></FieldRow>

    <template v-if="canMask">
      <CheckInput :value="!!modifiers.mask" label="Cut what is inside to its shape" hint="With a picture, the see-through parts of it cut too. The canvas always cuts to the box." @change="set({ mask: $event ? {} : null })" />
      <CheckInput v-if="modifiers.mask" :value="!!modifiers.mask.hideShape" label="Don’t show the shape itself" @change="set({ mask: $event ? { hideShape: true } : {} })" />
    </template>
    <CheckInput :value="!!modifiers.hidden" label="Starts hidden" hint="The plugin can show it later. The canvas shows it faintly." @change="set({ hidden: $event })" />
    <CheckInput :value="!!modifiers.group?.disabled" label="Buttons and inputs in it don’t react" @change="setGroup({ disabled: $event || undefined })" />
    <CheckInput :value="!!modifiers.group?.clickThrough" label="Clicks go through all of it" hint="To whatever is behind it." @change="setGroup({ clickThrough: $event || undefined })" />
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
</style>
