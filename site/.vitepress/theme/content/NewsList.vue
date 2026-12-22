<script setup lang="ts">
import { data as posts } from '../../../news/posts.data'
import { longDate } from '../lib/news'
</script>

<template>
  <ol class="posts">
    <li v-for="post in posts" :key="post.url">
      <a :href="post.url" class="plain">
        <span class="cover"><img :src="post.cover" alt="" width="1200" height="598" loading="lazy" /></span>
        <span class="text">
          <time :datetime="post.date">{{ longDate(post.date) }}</time>
          <strong>{{ post.title }}</strong>
          <span>{{ post.description }}</span>
        </span>
      </a>
    </li>
  </ol>
</template>

<style scoped>
.prose .posts {
  margin-top: 40px;
  padding: 0;
  list-style: none;
}

.posts li {
  margin: 0;
  border-top: 1px solid var(--line);
}

a {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 36px;
  align-items: center;
  padding: 28px 0;
}

.cover {
  border-radius: var(--radius-large);
  background: var(--surface);
  transition: background 0.2s;
}

a:hover .cover {
  background: var(--raised);
}

.posts .cover img {
  margin: 0;
  padding: 18px 24px;
  border: 0;
}

.text {
  display: grid;
  gap: 6px;
  max-width: 38rem;
}

time {
  color: var(--faint);
  font-size: 14px;
}

strong {
  font-size: 25px;
  font-stretch: 110%;
  line-height: 1.25;
  letter-spacing: -0.015em;
}

a:hover strong {
  color: var(--ember-hover);
}

.text span {
  color: var(--muted);
  line-height: 1.6;
}

@media (max-width: 700px) {
  a {
    grid-template-columns: 1fr;
    gap: 18px;
  }
}
</style>
