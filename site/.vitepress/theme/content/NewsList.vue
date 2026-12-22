<script setup lang="ts">
import { Search } from '@lucide/vue'
import { useRoute } from 'vitepress'
import { computed, onMounted, ref, watch } from 'vue'
import { data as posts } from '../../../news/posts.data'
import { longDate } from '../lib/news'
import NewsMeta from './NewsMeta.vue'

const latest = posts[0]!
const query = ref('')
const route = useRoute()

const found = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return posts.filter((post) => {
    const text = [post.title, post.description, post.author, longDate(post.date), ...post.tags].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
})

/** Tags link here with what to look for. */
function readAddress() {
  query.value = new URLSearchParams(location.search).get('q') ?? ''
  if (query.value) document.getElementById('all-news')?.scrollIntoView({ block: 'start' })
}

onMounted(readAddress)
watch(() => [route.path, (route as { query?: string }).query], () => typeof location !== 'undefined' && readAddress())

const scene = (name: string) => ({ backgroundImage: `url(/news/scenes/${name}.webp)` })
</script>

<template>
  <div class="news">
    <section class="latest">
      <div class="scene" :style="scene(latest.scene)" aria-hidden="true"></div>
      <div class="inner">
        <a :href="latest.url" class="art" tabindex="-1" aria-hidden="true"><img :src="latest.cover" alt="" width="1200" height="598" /></a>
        <div class="words">
          <h2><a :href="latest.url">{{ latest.title }}</a></h2>
          <NewsMeta v-bind="latest" />
          <p>{{ latest.description }}</p>
          <a class="button primary" :href="latest.url">Read it</a>
        </div>
      </div>
    </section>

    <section id="all-news" class="all">
      <h1>News and updates</h1>
      <p>What is new in Carbon and on this site. Every single change is in the <a href="/references/release-notes/">release notes</a>, and there is an <a href="/rss.xml" target="_self">RSS feed</a>.</p>
      <label class="search"><Search :size="18" /><span class="sr-only">Search the news</span><input v-model="query" type="search" class="field" placeholder="Search the news" /></label>
      <ul v-if="found.length">
        <li v-for="post in found" :key="post.url">
          <a :href="post.url" class="card" tabindex="-1" aria-hidden="true">
            <span class="scene" :style="scene(post.scene)"></span>
            <img :src="post.cover" alt="" width="1200" height="598" loading="lazy" />
          </a>
          <NewsMeta v-bind="post" />
          <h3><a :href="post.url">{{ post.title }}</a></h3>
          <p>{{ post.description }}</p>
        </li>
      </ul>
      <p v-else class="none">No post has “{{ query }}” in it. <button type="button" class="button small" @click="query = ''">Show all</button></p>
    </section>
  </div>
</template>

<style scoped>
.scene {
  position: absolute;
  inset: 0;
  z-index: -1;
  background-position: center;
  background-size: cover;
}

h1,
h2,
h3 {
  font-stretch: 114%;
  font-weight: 780;
  letter-spacing: -0.025em;
  text-transform: uppercase;
}

/* ---------- The newest post ---------- */

.latest {
  position: relative;
  display: grid;
  align-items: center;
  min-height: min(720px, 78vh);
  isolation: isolate;
  overflow: hidden;
}

.latest .scene {
  inset: -40px;
  filter: blur(18px);
  opacity: 0.6;
  mask-image: linear-gradient(#000 45%, transparent 96%);
}

.inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 40px;
  align-items: center;
  width: 100%;
  max-width: var(--page);
  margin: 0 auto;
  padding: 48px 24px 72px;
}

.art img {
  width: 100%;
  height: auto;
  filter: drop-shadow(0 18px 40px rgb(0 0 0 / 0.55));
  transition: transform 0.5s var(--ease);
}

.latest:has(a:hover) .art img {
  transform: scale(1.03);
}

.words {
  display: grid;
  gap: 16px;
  justify-items: start;
}

h2 {
  font-size: clamp(34px, 4.6vw, 64px);
  line-height: 1;
}

.words p {
  max-width: 34rem;
  color: var(--text);
  font-size: clamp(18px, 1.5vw, 22px);
  line-height: 1.5;
}

/* ---------- All of them ---------- */

.all {
  max-width: var(--page);
  margin: 0 auto;
  padding: 40px 24px 0;
  scroll-margin-top: var(--bar);
}

h1 {
  font-size: clamp(28px, 3.2vw, 42px);
  line-height: 1.1;
}

.all > p {
  max-width: 46rem;
  margin-top: 12px;
  color: var(--muted);
}

.all > p a {
  color: var(--text);
  text-decoration: underline;
  text-decoration-color: var(--ember);
  text-underline-offset: 3px;
}

.search {
  position: relative;
  display: block;
  margin-top: 26px;
}

.search svg {
  position: absolute;
  top: 15px;
  left: 16px;
  color: var(--faint);
}

.search input {
  min-height: 48px;
  padding-left: 46px;
  font-size: 16px;
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: 52px 24px;
  margin: 36px 0 0;
  padding: 0;
  list-style: none;
}

.card {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  margin-bottom: 16px;
  border-radius: var(--radius-large);
  isolation: isolate;
  overflow: hidden;
}

.card .scene {
  inset: -14px;
  filter: blur(7px) brightness(0.55);
  transition:
    filter 0.4s,
    transform 0.6s var(--ease);
}

.card img {
  width: 84%;
  height: auto;
  filter: drop-shadow(0 8px 18px rgb(0 0 0 / 0.5));
  transition: transform 0.5s var(--ease);
}

li:hover .card .scene {
  filter: blur(2px) brightness(0.7);
  transform: scale(1.04);
}

li:hover .card img {
  transform: scale(1.05);
}

h3 {
  margin-top: 14px;
  font-size: 23px;
  line-height: 1.15;
}

h2 a:hover,
h3 a:hover {
  color: var(--ember-hover);
}

li p {
  margin-top: 6px;
  color: var(--muted);
  line-height: 1.6;
}

@media (max-width: 800px) {
  .latest {
    min-height: 0;
  }

  .inner {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 28px 20px 56px;
  }

  .all {
    padding-inline: 20px;
  }
}

@media (prefers-reduced-motion: reduce) {
  img,
  .scene {
    transition: none !important;
  }
}
</style>
