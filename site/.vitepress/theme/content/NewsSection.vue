<script setup lang="ts">
/** A part of a post. Give it a name from /news/scenes to put that screenshot behind it. */
defineProps<{ scene?: string }>()
</script>

<template>
  <section class="news-section" :class="{ over: scene }">
    <img v-if="scene" class="behind" :src="`/news/scenes/${scene}.webp`" alt="" width="1600" height="900" loading="lazy" />
    <div class="column"><slot /></div>
  </section>
</template>

<style scoped>
.news-section {
  position: relative;
  isolation: isolate;
  padding: 40px 24px;
}

.over {
  overflow: hidden;
  padding-block: clamp(72px, 9vw, 130px);
}

/* prose styles pictures in the text. This one isn't. */
.news-section > img.behind {
  position: absolute;
  /* Past the edges, where the blur would fade out. */
  inset: -48px;
  z-index: -1;
  width: calc(100% + 96px);
  height: calc(100% + 96px);
  max-width: none;
  margin: 0;
  border: 0;
  border-radius: 0;
  object-fit: cover;
  object-position: center 30%;
  filter: blur(16px) saturate(0.55);
  opacity: 0.42;
  mask-image: linear-gradient(transparent, transparent 48px, #000 208px, #000 calc(100% - 208px), transparent calc(100% - 48px));
}

.column {
  max-width: 60rem;
  margin: 0 auto;
}

.over .column {
  padding: clamp(20px, 3vw, 40px);
  border-radius: var(--radius-large);
  background: rgb(20 19 18 / 0.86);
}
</style>
