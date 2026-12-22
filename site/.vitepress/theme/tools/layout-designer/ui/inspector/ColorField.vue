<script setup lang="ts">
import { readColor, writeChannels, writeHex } from '../../model/color'
import type { ColorRGBA } from '../../model/types'
import FieldRow from './FieldRow.vue'
import NumberInput from './NumberInput.vue'

const props = defineProps<{ value: ColorRGBA; label: string }>()
const emit = defineEmits<{ change: [value: ColorRGBA] }>()

function pick(e: Event) {
  const color = readColor((e.target as HTMLInputElement).value)
  if (color) emit('change', { ...color, a: props.value.a })
}

/** Six digits say nothing about how see-through it is, so that stays. */
function type(e: Event) {
  const input = e.target as HTMLInputElement
  const color = readColor(input.value)
  const hasAlpha = !/^#?([\da-f]{3}|[\da-f]{6})$/i.test(input.value.trim())
  if (color) emit('change', hasAlpha ? color : { ...color, a: props.value.a })
  input.value = writeChannels(color ? { ...color, a: hasAlpha ? color.a : props.value.a } : props.value)
}
</script>

<template>
  <FieldRow :label="label" plain>
    <input type="color" :aria-label="label" :value="writeHex(value)" @input="pick" />
    <input type="text" :aria-label="`${label} as numbers or hex`" title="Red, green, blue and opacity from 0 to 1. Hex and 0 to 255 work too." :value="writeChannels(value)" spellcheck="false" @change="type" @keydown.enter="($event.target as HTMLInputElement).blur()" />
  </FieldRow>
  <FieldRow label="Opacity" plain>
    <input type="range" min="0" max="1" step="0.01" :aria-label="`Opacity of ${label.toLowerCase()}`" :value="value.a" @input="emit('change', { ...value, a: ($event.target as HTMLInputElement).valueAsNumber })" />
    <div class="amount"><NumberInput :value="Math.round(value.a * 100)" :min="0" :max="100" label="Opacity in percent" @change="emit('change', { ...value, a: $event / 100 })" /></div>
  </FieldRow>
</template>

<style scoped>
input[type='color'] {
  flex: none;
  width: 34px;
  height: 30px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  cursor: pointer;
}

input[type='text'] {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
  font-family: var(--mono);
  font-size: 12px;
}

input[type='text']:focus {
  outline: none;
  border-color: var(--ember);
}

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
