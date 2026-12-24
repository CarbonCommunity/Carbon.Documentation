<script setup lang="ts">
import '../../layout-designer/fonts/fonts.css'

/** The middle of the view on foot, and what E does with what is there. */
defineProps<{ prompt: string }>()
</script>

<template>
  <div class="sight">
    <Transition name="look">
      <p v-if="prompt" role="status">
        <svg viewBox="0 0 26 38" aria-hidden="true"><path d="M2 2h21v33H2z" /><path class="leaf" d="M23 1v35l-9 2V7z" /><circle cx="17" cy="21" r="1.4" /></svg>
        <span><kbd>[E]</kbd> {{ prompt }}</span>
      </p>
    </Transition>
  </div>
</template>

<style scoped>
.sight {
  position: absolute;
  z-index: 1;
  width: 4px;
  height: 4px;
  margin: -2px 0 0 -2px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5);
  pointer-events: none;
}

.sight p {
  position: absolute;
  bottom: 16px;
  left: 50%;
  display: grid;
  justify-items: center;
  gap: 5px;
  color: #fff;
  font: 700 17px/1 'Roboto Condensed', sans-serif;
  text-transform: uppercase;
  white-space: nowrap;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.8);
  transform: translateX(-50%);
}

.look-enter-active,
.look-leave-active {
  /* A fade isn't motion, so it stays for those who turned that off. */
  transition: opacity 0.18s ease-out !important;
}

.look-enter-from,
.look-leave-to {
  opacity: 0;
}

.sight svg {
  width: 20px;
  height: 30px;
  fill: none;
  stroke: #fff;
  stroke-width: 2;
  filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.7));
}

.sight .leaf {
  fill: #fff;
  stroke: none;
}

.sight circle {
  fill: #333;
  stroke: none;
}

.sight kbd {
  color: #ff8a1f;
  font: inherit;
}
</style>
