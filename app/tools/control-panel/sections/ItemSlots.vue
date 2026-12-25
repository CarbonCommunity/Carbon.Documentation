<script setup lang="ts">
import { computed, type Component } from 'vue'
import type { Slot } from '../../server/calls'
import { number } from '../format'
import ItemPicture from '../ui/ItemPicture.vue'
import { describeItem, type InventoryState } from '../use-inventory'

/** Slots of one container in a row, or in as many rows as `columns` makes. */
const props = defineProps<{ inventory: InventoryState; container: 'main' | 'belt' | 'wear' | 'backpack'; label: string; count: number; columns: number; /** The first slot, when the ones before it are elsewhere. */ first?: number; /** Drawn in empty slots. */ icon?: Component; /** Instead of how many of it there are. */ badge?: string }>()
const { data, picked, isPlacing, itemAt, isPicked, press, dragged, drag, drop } = props.inventory

const slots = computed(() =>
  Array.from({ length: props.count }, (_, i) => {
    const slot: Slot = { container: props.container, position: (props.first ?? 0) + i }
    return { slot, item: itemAt(slot) }
  })
)
/** Only the icon goes along with the pointer, and the slot shows that it's being taken out. */
function lift(event: DragEvent, slot: Slot) {
  drag(slot)
  const { dataTransfer, currentTarget } = event
  const icon = (currentTarget as HTMLElement).querySelector('img')
  if (!dataTransfer) return
  dataTransfer.effectAllowed = 'move'
  if (!icon) return
  const { left, top, width, height } = icon.getBoundingClientRect()
  // Browsers disagree about the size of a bare image, so it's one inside a box. They take their picture of it right after this.
  const box = document.createElement('div')
  box.style.cssText = `position: fixed; top: -1000px; left: 0; width: ${width}px; height: ${height}px`
  const copy = new Image()
  copy.decoding = 'sync'
  copy.src = icon.src
  copy.style.cssText = 'width: 100%; height: 100%; object-fit: contain'
  box.append(copy)
  document.body.append(box)
  dataTransfer.setDragImage(box, event.clientX - left, event.clientY - top)
  setTimeout(() => box.remove())
}

const isLifted = (slot: Slot) => dragged.value?.container === slot.container && dragged.value.position === slot.position
const labelOf = (position: number) => (props.count > 1 ? `${props.label} ${position + 1}` : props.label)
</script>

<template>
  <div class="slots" role="group" :aria-label="label" :style="{ '--columns': columns }">
    <button
      v-for="{ slot, item } in slots"
      :key="slot.position"
      type="button"
      class="slot"
      :class="{ waiting: !data, target: isPlacing && !isPicked(slot), lifted: isLifted(slot), active: container === 'belt' && slot.position === data?.activeSlot }"
      :aria-pressed="isPicked(slot)"
      :aria-label="item ? describeItem(item) : `Empty, ${labelOf(slot.position)}`"
      :title="item ? describeItem(item) : undefined"
      :disabled="!item && !picked && !dragged"
      :draggable="!!item"
      @click="press(slot)"
      @dragstart="lift($event, slot)"
      @dragend="drag(null)"
      @dragover.prevent
      @drop.prevent="drop(slot)"
    >
      <template v-if="item">
        <ItemPicture :short-name="item.shortName" />
        <span v-if="item.hasCondition" class="condition"><i :style="{ height: `${item.conditionLeft * 100}%` }" /></span>
        <span v-if="badge || item.amount > 1" class="amount numbers">{{ badge || `x${number(item.amount)}` }}</span>
      </template>
      <component :is="icon" v-else-if="icon" class="icon" aria-hidden="true" />
      <span v-if="container === 'belt'" class="key numbers" aria-hidden="true">{{ slot.position + 1 }}</span>
    </button>
  </div>
</template>

<style scoped>
.slots {
  display: grid;
  grid-template-columns: repeat(var(--columns), var(--slot));
  gap: var(--gap);
}

.slot {
  position: relative;
  display: grid;
  place-items: center;
  height: var(--slot);
  overflow: hidden;
  background: rgb(236 232 226 / 0.075);
  transition: background 0.1s;
}

.slot.lifted :deep(img),
.slot.lifted .amount,
.slot.lifted .condition {
  opacity: 0.3;
}

.slot:disabled {
  opacity: 1;
  cursor: default;
}

.slot:not(:disabled):hover {
  background: rgb(236 232 226 / 0.16);
}

.waiting {
  animation: waiting 0.9s ease-in-out infinite alternate;
}

@keyframes waiting {
  to {
    background: rgb(236 232 226 / 0.03);
  }
}

.icon {
  width: 44%;
  height: 44%;
  color: var(--text);
  opacity: 0.16;
  stroke-width: 1.4;
}

.slot.target {
  box-shadow: inset 0 0 0 1px rgb(127 169 201 / 0.45);
}

.slot.active {
  background: rgb(127 169 201 / 0.3);
}

.slot[aria-pressed='true'] {
  background: #1f6596;
}

.condition {
  position: absolute;
  inset: 0 auto 0 0;
  display: flex;
  align-items: flex-end;
  width: 4px;
  background: rgb(127 191 122 / 0.22);
}

.condition i {
  width: 100%;
  background: #8fb83b;
}

.amount {
  position: absolute;
  right: 5px;
  bottom: 2px;
  font-size: 12.5px;
  line-height: 1.3;
  text-shadow: 0 0 3px #000, 0 1px 2px #000;
}

.key {
  position: absolute;
  top: 2px;
  right: 5px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.3;
}
</style>
