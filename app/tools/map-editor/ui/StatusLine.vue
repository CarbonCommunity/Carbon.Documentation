<script setup lang="ts">
import { computed, inject } from 'vue'
import { gridSquare } from '../../control-panel/map3d/world/places'
import { editorKey } from '../editor'

/** Along the bottom: what the mouse and the keys do at the left, where the pointer is at the right. */
const props = defineProps<{ hints: [string, string][]; /** A total of 0 is not known yet. */ loading: { text: string; done: number; total: number }; /** From side to side, below a drawer. */ isAcross: boolean }>()
const { document, spot } = inject(editorKey)!
const percent = computed(() => (props.loading.total ? Math.floor((props.loading.done / props.loading.total) * 100) : null))
</script>

<template>
  <footer v-if="document" class="line" :class="{ across: isAcross }">
    <p class="hints"><span v-for="[key, what] in hints" :key="key"><kbd>{{ key }}</kbd>{{ what }}</span></p>
    <p v-if="loading.text || spot" class="facts">
      <span v-if="loading.text" class="loading" :title="percent === null ? undefined : 'Objects load in groups, the nearest first. The total grows as you move to new places.'">
        <span>{{ loading.text }}</span>
        <span class="bar" :class="{ unknown: percent === null }" role="progressbar" :aria-label="loading.text" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent ?? undefined"><i :style="percent === null ? undefined : { width: `${percent}%` }" /></span>
        <template v-if="percent !== null"><b class="percent">{{ percent }}%</b><span>{{ loading.done.toLocaleString('en') }} of {{ loading.total.toLocaleString('en') }} groups</span></template>
      </span>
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
  background: var(--glass);
  backdrop-filter: var(--frost);
}

p {
  height: 27px;
  padding: 0 11px;
  overflow: hidden;
  border-top: 1px solid var(--edge);
  background: var(--glass);
  backdrop-filter: var(--frost);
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
  backdrop-filter: none;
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
  display: flex;
  gap: 9px;
  align-items: center;
}

.bar {
  position: relative;
  width: 120px;
  height: 8px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  background: var(--well);
}

.bar i {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--ember);
  transition: width 0.2s linear;
}

/* How much there is to do isn't known: a piece that goes from side to side. */
.unknown i {
  width: 30%;
  animation: sweep 1.1s ease-in-out infinite alternate;
}

@keyframes sweep {
  to {
    left: 70%;
  }
}

/* Room for 100%, so the bar stays where it is. */
.percent {
  min-width: 4ch;
  text-align: right;
}

@media (prefers-reduced-motion: reduce) {
  .bar i {
    transition: none;
    animation: none;
  }

  /* Standing still, a piece would look like how far it is. */
  .unknown i {
    width: 100%;
    background: repeating-linear-gradient(135deg, var(--ember-deep) 0 4px, transparent 4px 8px);
  }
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
