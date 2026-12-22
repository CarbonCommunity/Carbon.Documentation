<script setup lang="ts">
/** Carbon's mark. `turns` counts how often it was spun, one blade at a time. */
defineProps<{ turns?: number }>()
</script>

<template>
  <svg class="rotor" viewBox="0 0 660 672" fill="currentColor" aria-hidden="true">
    <g :style="{ transform: `rotate(${(turns ?? 0) * 120}deg)` }">
      <path d="M256 2h186c-24 57-37 115-38 171H292C290 113 279 57 256 2Z" />
      <path d="M292 207h116v56H292z" />
      <path d="M0 262c57 23 113 35 167 36v119c-57 1-113 12-167 31V262Z" />
      <path d="M202 296h54v121h-54z" />
      <path d="m345 321 36 35-35 40-37-38z" />
      <path d="m443 374 36 43-78 80-40-40z" />
      <path d="M508 439c45 43 94 75 147 96L525 669c-21-54-53-104-95-149l78-81Z" />
    </g>
  </svg>
</template>

<style scoped>
.rotor g {
  transform-origin: 345px 358px;
  transition: transform 0.9s cubic-bezier(0.3, 1.4, 0.5, 1);
}
</style>
