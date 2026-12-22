<script setup lang="ts">
import { useData } from '../lib/page'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { data as posts } from '../../site/news/posts.data'
import NewsMeta from './NewsMeta.vue'
import PhotoViewer from './PhotoViewer.vue'

/** Wraps a post: the top is made from its frontmatter, the rest is the text, in NewsSections. */
const { frontmatter } = useData()
const date = computed(() => new Date(frontmatter.value.date).toISOString().slice(0, 10))
const others = computed(() => posts.filter((post) => post.title !== frontmatter.value.title).slice(0, 3))

const root = ref<HTMLElement>()
const viewer = ref<InstanceType<typeof PhotoViewer>>()
let watcher: IntersectionObserver | undefined

/** The photos in the text. Not the ones behind it, and not ones that are links. */
function photoOf(target: EventTarget | null) {
  const image = (target as HTMLElement).closest<HTMLImageElement>('.column img')
  return image && !image.closest('a') ? image : undefined
}

function openPhoto(event: Event) {
  const image = photoOf(event.target)
  if (!image) return
  event.preventDefault()
  viewer.value!.open(image)
}

// The photos come from Markdown, so what makes them work with a keyboard is added here.
onMounted(() => {
  for (const image of root.value!.querySelectorAll<HTMLImageElement>('.column img')) {
    if (!photoOf(image)) continue
    image.tabIndex = 0
    image.setAttribute('role', 'button')
    image.setAttribute('aria-label', `Open photo: ${image.alt}`)
  }
})

// Videos play on their own while they are on screen, without sound.
onMounted(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const video = target as HTMLVideoElement
        if (isIntersecting) video.play().catch(() => {})
        else video.pause()
      }
    },
    { threshold: 0.5 }
  )
  for (const video of root.value!.querySelectorAll('video')) {
    video.muted = true
    video.loop = true
    watcher.observe(video)
  }
})
onBeforeUnmount(() => watcher?.disconnect())
</script>

<template>
  <article ref="root" class="news-post">
    <header>
      <img class="behind" :src="`/news/scenes/${frontmatter.scene}.webp`" alt="" width="1920" height="1080" />
      <img class="art" :src="frontmatter.cover" alt="" width="1200" height="598" />
      <h1>{{ frontmatter.title }}</h1>
      <NewsMeta :author="frontmatter.author" :date="date" :tags="frontmatter.tags ?? []" />
      <p>{{ frontmatter.description }}</p>
    </header>
    <div class="prose body" @click="openPhoto" @keydown.enter="openPhoto" @keydown.space="openPhoto"><slot /></div>
    <nav class="more" aria-label="More news">
      <h2>More news</h2>
      <ul>
        <li v-for="post in others" :key="post.url">
          <a :href="post.url"><strong>{{ post.title }}</strong><span>{{ post.description }}</span></a>
        </li>
      </ul>
    </nav>
    <PhotoViewer ref="viewer" />
  </article>
</template>

<style>
.news-post > header {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 18px;
  padding: clamp(24px, 5vw, 72px) 20px clamp(40px, 5vw, 72px);
  isolation: isolate;
  overflow: hidden;
  text-align: center;
}

.news-post > header > .behind {
  position: absolute;
  /* Past the edges, where the blur would fade out. */
  inset: -48px;
  z-index: -1;
  width: calc(100% + 96px);
  height: calc(100% + 96px);
  max-width: none;
  object-fit: cover;
  filter: blur(5px);
  opacity: 0.62;
  mask-image: linear-gradient(#000 35%, transparent 90%);
}

.news-post > header > .art {
  width: min(100%, 760px);
  height: auto;
  filter: drop-shadow(0 24px 50px rgb(0 0 0 / 0.6));
}

.news-post > header > h1 {
  font-size: clamp(36px, 5.4vw, 76px);
  font-stretch: 116%;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.03em;
  text-transform: uppercase;
}

.news-post > header > .meta {
  justify-content: center;
}

.news-post > header > p {
  max-width: 42rem;
  color: #d8d2c8;
  font-size: clamp(18px, 1.6vw, 23px);
  line-height: 1.5;
}

.news-post .body h2 {
  margin-top: 0;
  font-size: clamp(25px, 2.7vw, 36px);
  font-stretch: 114%;
  font-weight: 780;
  letter-spacing: -0.025em;
  text-transform: uppercase;
}

.news-post .column img[role='button'] {
  cursor: zoom-in;
}

.news-post .body video {
  width: 100%;
  height: auto;
  margin-top: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.news-post .body p:has(> img + img) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.news-post .more {
  max-width: calc(60rem + 48px);
  margin: 72px auto 0;
  padding: 0 24px;
}

.news-post .more h2 {
  font-size: 20px;
}

.news-post .more ul {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 24px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

.news-post .more a {
  display: block;
  height: 100%;
  padding-top: 14px;
  border-top: 2px solid var(--line-strong);
}

.news-post .more a:hover {
  border-color: var(--ember);
}

.news-post .more strong {
  display: block;
  font-size: 18px;
}

.news-post .more span {
  color: var(--muted);
  font-size: 14.5px;
}

@media (max-width: 560px) {
  .news-post .body p:has(> img + img) {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>
