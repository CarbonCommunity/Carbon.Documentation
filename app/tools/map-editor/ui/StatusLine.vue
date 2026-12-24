<script setup lang="ts">
import { inject } from 'vue'
import { gridSquare } from '../../control-panel/map3d/world/places'
import { editorKey } from '../editor'

/** Along the bottom: what the mouse and the keys do at the left, where the pointer is at the right. */
defineProps<{ hints: [string, string][]; loading: { text: string; part: number }; /** From side to side, below a drawer. */ isAcross: boolean }>()
const { document, spot } = inject(editorKey)!
</script>

<template>
  <footer v-if="document" class="line" :class="{ across: isAcross }">
    <p class="hints"><span v-for="[key, what] in hints" :key="key"><kbd>{{ key }}</kbd>{{ what }}</span></p>
    <p v-if="loading.text || spot" class="facts">
      <span v-if="loading.text" class="loading" role="status"><i :style="{ transform: `scaleX(${loading.part || 0.05})` }" />{{ loading.text }}</span>
      <template v-if="spot"><b>{{ gridSquare(spot.position, document.size) }}</b><span>{{ spot.position[0].toFixed(1) }}, {{ spot.position[2].toFixed(1) }}</span><span>{{ spot.position[1].toFixed(1) }} m high</span><span>{{ Math.round(spot.slope) }}° slope</span></template>
    </p>
  </footer>
</template>

<style scoped>
.line {
  position: absolute;
  z-index: 1;
  right: 0;
  bottom: 0;
  left: 55px;
  display: flex;
  justify-content: space-between;
  height: 27px;
  color: var(--muted);
  pointer-events: none;
}

.across {
  border-top: 1px solid var(--edge);
  background: var(--panel);
}

p {
  height: 27px;
  padding: 0 11px;
  overflow: hidden;
  border-top: 1px solid var(--edge);
  background: var(--panel);
  line-height: 26px;
  white-space: nowrap;
  cursor: default;
}

/* Only the gap between the two ends lets the mouse through to the map. */
p,
.across {
  pointer-events: auto;
}

.across p {
  border: 0;
  background: none;
}

/* What doesn't fit goes as a whole, from the end. */
.hints {
  display: flex;
  flex-wrap: wrap;
  column-gap: 15px;
  border-right: 1px solid var(--edge);
}

kbd {
  margin-right: 5px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-weight: 680;
}

.facts {
  display: flex;
  flex: none;
  gap: 14px;
  margin-left: auto;
  border-left: 1px solid var(--edge);
  font-variant-numeric: tabular-nums;
}

b {
  color: var(--text);
  font-weight: 640;
}

.loading {
  position: relative;
  color: var(--faint);
}

.loading i {
  position: absolute;
  right: 0;
  bottom: 3px;
  left: 0;
  height: 1px;
  background: var(--ember);
  transform-origin: left;
}

@media (max-width: 1500px) {
  .line {
    left: 53px;
  }
}

@media (max-width: 719px) {
  .line {
    display: none;
  }
}
</style>
