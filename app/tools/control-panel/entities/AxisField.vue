<script setup lang="ts">
/** A number with its axis in front. Dragging the letter sideways changes it, finer with Shift held. */
const props = defineProps<{ axis: 'X' | 'Y' | 'Z'; label: string; /** How much a pixel is. */ step: number }>()
const value = defineModel<number>({ required: true })

let exact = 0
function grab(event: PointerEvent) {
  if ((event.currentTarget as HTMLElement).closest('fieldset')?.disabled) return
  exact = Number(value.value) || 0
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function drag(event: PointerEvent) {
  if (!(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return
  exact += event.movementX * props.step * (event.shiftKey ? 0.1 : 1)
  value.value = Math.round(exact * 100) / 100
}
</script>

<template>
  <div class="axis" :class="axis">
    <span title="Drag sideways to change it" aria-hidden="true" @pointerdown.prevent="grab" @pointermove="drag">{{ axis }}</span>
    <input v-model.number="value" class="numbers" type="number" step="any" required :aria-label="label" />
  </div>
</template>

<style scoped>
.axis {
  display: flex;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.axis:focus-within {
  border-color: var(--ember);
}

span {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  background: var(--raised);
  color: var(--color);
  font-size: 13px;
  font-weight: 650;
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
}

span:hover {
  background: var(--line-strong);
}

.X {
  --color: #ef8078;
}

.Y {
  --color: #8fcb8a;
}

.Z {
  --color: #86b6dc;
}

input {
  flex: 1;
  width: 0;
  min-height: 32px;
  padding: 0 7px;
  border: 0;
  outline: none;
  background: none;
  font: inherit;
  font-size: 13.5px;
  appearance: textfield;
}

input::-webkit-inner-spin-button {
  display: none;
}
</style>
