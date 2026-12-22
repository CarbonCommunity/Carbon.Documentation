<script setup lang="ts">
import { useData } from 'vitepress'
import { longDate } from '../lib/news'

/** Wraps a post: a readable column, the date from the frontmatter, and pictures side by side when they share a paragraph. */
const { frontmatter } = useData()
</script>

<template>
  <article>
    <p class="meta"><a class="plain" href="/news/">News</a> <time :datetime="frontmatter.date">{{ longDate(frontmatter.date) }}</time> by {{ frontmatter.author }}</p>
    <slot />
  </article>
</template>

<style>
.prose article {
  max-width: 46rem;
  margin: 0 auto;
}

.prose article > .meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin: 0 0 14px;
  color: var(--faint);
  font-size: 14.5px;
}

.prose article > .meta a {
  color: var(--ember);
}

.prose article video {
  width: 100%;
  margin-top: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.prose article p:has(> img + img) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

@media (max-width: 560px) {
  .prose article p:has(> img + img) {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
