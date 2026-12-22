<script setup lang="ts">
/** The picture behind the top of a page. It fades into the background, darker where the text and the outline are. */
defineProps<{ name: string }>()
</script>

<template>
  <div class="page-scene" aria-hidden="true">
    <img :key="name" :src="`/scenes/${name}.webp`" alt="" width="960" height="540" />
  </div>
</template>

<style scoped>
.page-scene {
  position: absolute;
  inset: 0 0 auto;
  z-index: -1;
  height: min(760px, 100dvh);
  overflow: hidden;
  mask-image: linear-gradient(#000 30%, transparent);
  pointer-events: none;
}

img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.36;
  mask-image: linear-gradient(90deg, rgb(0 0 0 / 0.35), rgb(0 0 0 / 0.5) 45%, #000 72%, #000 78%, rgb(0 0 0 / 0.5) 86%);
  animation: appear 0.7s ease-out;
}

@keyframes appear {
  from {
    opacity: 0;
  }
}

@media (max-width: 900px) {
  .page-scene {
    height: 460px;
  }

  img {
    mask-image: linear-gradient(90deg, rgb(0 0 0 / 0.55), rgb(0 0 0 / 0.75));
  }
}

@media print, (prefers-contrast: more), (forced-colors: active) {
  .page-scene {
    display: none;
  }
}
</style>
