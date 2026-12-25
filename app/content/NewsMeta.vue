<script setup lang="ts">
import { longDate } from '../lib/news'

/** Who wrote a post, when, and what it is about. */
defineProps<{ author: string; date: string; tags: string[] }>()
</script>

<template>
  <div class="meta">
    <span>{{ author }}, <time :datetime="date">{{ longDate(date) }}</time></span>
    <a v-for="tag in tags" :key="tag" :href="`/news/?q=${encodeURIComponent(tag)}`">{{ tag }}</a>
  </div>
</template>

<style scoped>
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

span,
a {
  padding: 3px 9px;
  border-radius: var(--radius);
  background: rgb(236 232 226 / 0.1);
  color: #cdc6bc;
  font-size: 13px;
  font-weight: 540;
  line-height: 1.5;
}

a {
  background: rgb(203 53 32 / 0.28);
  color: #ff8a6d;
  transition: background 0.15s;
}

a:hover {
  background: rgb(203 53 32 / 0.55);
  color: #fff;
}
</style>
