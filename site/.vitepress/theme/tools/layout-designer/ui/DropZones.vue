<script setup lang="ts">
import { computed } from 'vue'
import { dropSpot } from '../state/dock'
import type { DockSide, PaneId } from '../state/dockTree'

/** Shown over a pane while another one is dragged. The middle puts them behind tabs, a side puts them next to each other. */
const props = defineProps<{ pane: PaneId }>()

const sides = computed<DockSide[]>(() => ['left', 'right', 'top', 'bottom', ...(props.pane === 'canvas' ? [] : ['center' as const])])
const side = computed(() => (dropSpot.value?.pane === props.pane ? dropSpot.value.side : null))
</script>

<template>
  <div class="zones" @pointerleave="dropSpot = null">
    <div v-for="x in sides" :key="x" class="zone" :class="x" @pointerenter="dropSpot = { pane, side: x }" />
    <div v-if="side" class="result" :class="side" />
  </div>
</template>

<style scoped>
.zones {
  position: absolute;
  inset: 0;
  z-index: 6;
}

.zone,
.result {
  position: absolute;
  inset: 0;
}

.zone.left {
  right: 70%;
}

.zone.right {
  left: 70%;
}

.zone.top {
  inset: 0 30% 65%;
}

.zone.bottom {
  inset: 65% 30% 0;
}

.zone.center {
  inset: 35% 30%;
}

.result {
  border: 1px solid var(--ember);
  background: var(--ember-tint);
  pointer-events: none;
}

.result.left {
  right: 50%;
}

.result.right {
  left: 50%;
}

.result.top {
  bottom: 50%;
}

.result.bottom {
  top: 50%;
}
</style>
