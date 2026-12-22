<script setup lang="ts">
/**
 * Screenshots from Facepunch's Rust devblogs that fade into each other and into the page.
 * The files are blurred already, which keeps each one under 20 KB and spares the browser the work.
 */
const shots = ['forest', 'base', 'jungle', 'oilrig']
</script>

<template>
  <div class="backdrop" aria-hidden="true">
    <img v-for="(shot, index) in shots" :key="shot" :src="`/carbon-3/${shot}.webp`" alt="" width="1280" height="720" :style="{ animationDelay: `${index * 10 - 2}s` }" />
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0 0 auto;
  z-index: -1;
  height: min(1000px, 58vw + 280px);
  overflow: hidden;
  opacity: 0.8;
  mask-image: linear-gradient(#000 40%, rgb(0 0 0 / 0.4) 72%, transparent);
  pointer-events: none;
}

/* Darker on the left and at the edges, where the text is. */
.backdrop::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, rgb(20 19 18 / 0.55), rgb(20 19 18 / 0.35) 45%, rgb(20 19 18 / 0.6));
}

img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  animation: pass 40s linear infinite;
}

/* The first one is there from the start. */
img:first-child {
  opacity: 1;
}

@keyframes pass {
  0% {
    opacity: 0;
    transform: scale(1.02);
  }

  5%,
  25% {
    opacity: 1;
  }

  30%,
  100% {
    opacity: 0;
    transform: scale(1.09);
  }
}

@media (prefers-reduced-motion: reduce) {
  img {
    animation: none;
  }
}
</style>
