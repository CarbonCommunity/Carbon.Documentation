<script setup lang="ts">
import { computed } from 'vue'
import { applyAnchorPreset, canvasHeight, canvasWidth, round } from '../../model/geometry'
import { hasOwnWish, SIZING } from '../../model/stack'
import type { DesignerElement, ItemModifier, Vec2 } from '../../model/types'
import { byId, canvas, isInStack, rectOf } from '../../state/document'
import { fill, layoutOf, setIgnored, setItem, snapSelection, update } from '../../state/edit'
import CheckInput from './CheckInput.vue'
import FieldRow from './FieldRow.vue'
import InspectorGroup from './InspectorGroup.vue'
import NumberInput from './NumberInput.vue'

const props = defineProps<{ element: DesignerElement }>()

const SPOTS = (['top', 'middle', 'bottom'] as const).flatMap((v) => (['left', 'center', 'right'] as const).map((h) => ({ h, v })))

type Axis = 'x' | 'y'
const HOLDS: Record<Axis, { label: string; min: number; max: number }[]> = {
  x: [
    { label: 'Left', min: 0, max: 0 },
    { label: 'Middle', min: 0.5, max: 0.5 },
    { label: 'Right', min: 1, max: 1 },
    { label: 'Stretch', min: 0, max: 1 },
  ],
  y: [
    { label: 'Top', min: 1, max: 1 },
    { label: 'Middle', min: 0.5, max: 0.5 },
    { label: 'Bottom', min: 0, max: 0 },
    { label: 'Stretch', min: 0, max: 1 },
  ],
}

const isHeld = (axis: Axis, { min, max }: { min: number; max: number }) => props.element.anchorMin[axis] === min && props.element.anchorMax[axis] === max

function hold(axis: Axis, { min, max }: { min: number; max: number }) {
  const { element } = props
  const parent = (element.parentId && rectOf(element.parentId)) || { w: canvasWidth(canvas), h: canvasHeight(canvas) }
  update(element.id, applyAnchorPreset(element, parent.w, parent.h, { ...element.anchorMin, [axis]: min }, { ...element.anchorMax, [axis]: max }))
}

const isPlaced = computed(() => !!layoutOf(props.element.parentId))
const rect = computed(() => rectOf(props.element.id))

// In a row or column, an element says what it would like and the game does the rest.
const stack = computed(() => (props.element.parentId ? byId.value.get(props.element.parentId)?.modifiers?.stack : undefined))
const isStacked = computed(() => isInStack(props.element))
const item = computed<ItemModifier>(() => props.element.modifiers?.item ?? {})
const patchItem = (patch: ItemModifier) => setItem(props.element.id, { ...item.value, ...patch })

const sides = computed(() =>
  (['x', 'y'] as const).map((axis) => {
    const isSized = !!stack.value && SIZING[axis === 'x' ? stack.value.widths : stack.value.heights].isSized
    const isFixed = !!(axis === 'x' ? item.value.fixedWidth : item.value.fixedHeight)
    const isFitted = !isSized && !!(axis === 'x' ? props.element.modifiers?.fit?.width : props.element.modifiers?.fit?.height)
    const canFix = isSized && hasOwnWish(props.element)
    return { axis, isSized, isFixed, canFix, hasSize: !isFitted && (!canFix || isFixed), size: round(props.element.offsetMax[axis] - props.element.offsetMin[axis], 1) }
  })
)

function setSize(axis: Axis, size: number) {
  const { offsetMin, offsetMax } = props.element
  // Its size there is what is between the offsets.
  update(props.element.id, axis === 'x' ? { offsetMax: { ...offsetMax, x: offsetMin.x + size } } : { offsetMin: { ...offsetMin, y: offsetMax.y - size } })
}

function setFixed(axis: Axis, isFixed: boolean) {
  if (isFixed && rect.value) setSize(axis, Math.round(axis === 'x' ? rect.value.w : rect.value.h))
  patchItem(axis === 'x' ? { fixedWidth: isFixed } : { fixedHeight: isFixed })
}

const summary = computed(() => {
  const { anchorMin, anchorMax } = props.element
  const wide = anchorMin.x !== anchorMax.x
  const tall = anchorMin.y !== anchorMax.y
  if (wide && tall) return 'Grows and shrinks with its parent in both directions.'
  if (wide) return 'Gets as wide as its parent allows. The height stays.'
  if (tall) return 'Gets as tall as its parent allows. The width stays.'
  return 'Keeps its size on every screen.'
})

type Corner = 'anchorMin' | 'anchorMax' | 'offsetMin' | 'offsetMax'
const set = (corner: Corner, axis: Axis, value: number) => update(props.element.id, { [corner]: { ...props.element[corner], [axis]: value } as Vec2 })
</script>

<template>
  <InspectorGroup title="Position and size">
    <p v-if="isPlaced" class="note">Its container places it. Resizing it here or on the canvas changes every item in the container.</p>
    <template v-else-if="isStacked">
      <p class="note">{{ stack?.direction === 'horizontal' ? 'The row' : 'The column' }} it is in places it.</p>
      <template v-for="side in sides" :key="side.axis">
        <CheckInput v-if="side.canFix" :value="side.isFixed" :label="side.axis === 'x' ? 'A width of its own' : 'A height of its own'" hint="Instead of the size of its content." @change="setFixed(side.axis, $event)" />
        <FieldRow v-if="side.hasSize" :label="side.axis === 'x' ? 'Width' : 'Height'"><NumberInput :value="side.size" :min="0" @change="setSize(side.axis, $event)" /></FieldRow>
        <template v-if="side.isSized">
          <FieldRow label="At least"><NumberInput :value="(side.axis === 'x' ? item.minWidth : item.minHeight) ?? 0" :min="0" :label="side.axis === 'x' ? 'Smallest width' : 'Smallest height'" @change="patchItem(side.axis === 'x' ? { minWidth: $event } : { minHeight: $event })" /></FieldRow>
          <FieldRow label="Share" hint="Of the room that is left. With 2 it gets twice as much as one with 1."><NumberInput :value="(side.axis === 'x' ? item.growWidth : item.growHeight) ?? 0" :min="0" :label="side.axis === 'x' ? 'Share of the width that is left' : 'Share of the height that is left'" @change="patchItem(side.axis === 'x' ? { growWidth: $event } : { growHeight: $event })" /></FieldRow>
        </template>
      </template>
    </template>
    <template v-else>
      <div class="place">
        <div class="spots" role="group" aria-label="Move to">
          <button v-for="{ h, v } in SPOTS" :key="`${v} ${h}`" type="button" :aria-label="`Move to the ${v} ${h}`" :title="`Move to the ${v} ${h}`" @click="snapSelection(h, v)" />
        </div>
        <div class="fill">
          <span>Fill the parent</span>
          <div class="segments">
            <button type="button" @click="fill(element.id, 'x')">Width</button>
            <button type="button" @click="fill(element.id, 'y')">Height</button>
            <button type="button" @click="fill(element.id, 'both')">Both</button>
          </div>
        </div>
      </div>
      <div v-for="axis in ['x', 'y'] as const" :key="axis" class="hold">
        <span>{{ axis === 'x' ? 'Held sideways' : 'Held up and down' }}</span>
        <div class="segments">
          <button v-for="x in HOLDS[axis]" :key="x.label" type="button" :aria-pressed="isHeld(axis, x)" @click="hold(axis, x)">{{ x.label }}</button>
        </div>
      </div>
      <p class="note">{{ summary }} Pick another screen above the canvas to see it.</p>
    </template>
    <CheckInput v-if="stack" :value="!!item.ignore" :label="`Not part of the ${stack.direction === 'horizontal' ? 'row' : 'column'}`" hint="For backgrounds and badges. It keeps its own place." @change="setIgnored(element.id, $event)" />
    <p v-if="rect" class="size">{{ round(rect.w, 1) }} × {{ round(rect.h, 1) }} px on a 1280 × 720 screen</p>
  </InspectorGroup>

  <InspectorGroup title="Anchors and offsets" closed>
    <p class="note">The numbers as they are in the code. Anchors are parts of the parent from 0 to 1, offsets are pixels from there. Y goes up.</p>
    <FieldRow v-for="[corner, label, step] in [['anchorMin', 'Anchor min', 0.01], ['anchorMax', 'Anchor max', 0.01], ['offsetMin', 'Offset min', 1], ['offsetMax', 'Offset max', 1]] as [Corner, string, number][]" :key="corner" :label="label" plain>
      <NumberInput :value="round(element[corner].x)" :step="step" :label="`${label} X`" @change="set(corner, 'x', $event)" />
      <NumberInput :value="round(element[corner].y)" :step="step" :label="`${label} Y`" @change="set(corner, 'y', $event)" />
    </FieldRow>
  </InspectorGroup>
</template>

<style scoped>
.place {
  display: flex;
  align-items: center;
  gap: 16px;
}

.spots {
  display: grid;
  grid-template-columns: repeat(3, 24px);
  flex: none;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
}

.spots button {
  display: grid;
  place-items: center;
  height: 20px;
}

.spots button::after {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: var(--radius);
  background: var(--faint);
}

.spots button:hover::after {
  width: 11px;
  height: 9px;
  background: var(--ember);
}

.fill,
.hold {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--muted);
  font-size: 13.5px;
}

.segments {
  max-width: 100%;
}

.segments button {
  flex: 1;
  padding: 3px 8px;
  font-size: 12.5px;
}

.note,
.size {
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}

.size {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
</style>
