<script setup lang="ts">
import type { Act } from './lessons'

/** The mouse button to press and the keys to hold, as a picture that moves a little. */
defineProps<{ act: Act }>()
</script>

<template>
  <span class="act" aria-hidden="true">
    <kbd v-for="x in act.keys" :key="x">{{ x }}</kbd>
    <i v-if="act.keys?.length && act.mouse">+</i>
    <svg v-if="act.mouse" :class="{ drag: act.isDrag, press: !act.isDrag }" viewBox="0 0 34 40" width="29" height="34">
      <rect class="body" x="7" y="3" width="20" height="32" rx="10" />
      <path v-if="act.mouse === 'left'" class="lit" d="M16 3.5V16H7.5V13a9.5 9.5 0 0 1 8.5-9.5Z" />
      <path v-if="act.mouse === 'right'" class="lit" d="M18 3.5V16h8.5V13A9.5 9.5 0 0 0 18 3.5Z" />
      <path class="body" d="M17 3v13M7 16h20" />
      <rect class="wheel" :class="{ lit: act.mouse === 'wheel' }" x="15.5" y="7.5" width="3" height="6" rx="1.5" />
    </svg>
  </span>
</template>

<style scoped>
.act {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}

kbd {
  min-width: 23px;
  padding: 2px 6px;
  border: 1px solid var(--line-strong);
  border-bottom-width: 3px;
  border-radius: 4px;
  background: var(--raised);
  color: #fff;
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  text-align: center;
}

i {
  color: var(--faint);
  font-style: normal;
}

.body {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.4;
}

.wheel {
  fill: var(--muted);
}

.lit {
  fill: var(--ember);
}

.press .lit {
  animation: press 1.5s ease-in-out infinite;
}

.drag {
  animation: drag 2.2s ease-in-out infinite;
}

@keyframes press {
  50% {
    opacity: 0.25;
  }
}

@keyframes drag {
  0%,
  100% {
    transform: translateX(-3px);
  }

  50% {
    transform: translateX(4px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .drag,
  .press .lit {
    animation: none;
  }
}
</style>
