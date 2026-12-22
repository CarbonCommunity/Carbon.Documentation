<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import { ArrowLeft, ArrowRight, Shuffle } from '@lucide/vue'

/** A few random plugins from Codefling and OxideMod. data/plugins.json is written by scripts/sync-plugins.mjs. */
interface Plugin {
  name: string
  author: string
  summary: string
  url: string
  image: string
  paid: boolean
}

type Card = Plugin & { source: 'Codefling' | 'OxideMod' }

const PER_SOURCE = 5

let known: { codefling: Plugin[]; oxidemod: Plugin[] } | undefined
const cards = shallowRef<Card[]>([])
const failed = ref(false)
const broken = ref(new Set<string>())
const atStart = ref(true)
const atEnd = ref(false)
const track = useTemplateRef('track')

function pick(list: Plugin[]) {
  const rest = [...list]
  return Array.from({ length: Math.min(PER_SOURCE, rest.length) }, () => rest.splice(Math.floor(Math.random() * rest.length), 1)[0])
}

async function shuffle() {
  if (!known) return
  const oxidemod = pick(known.oxidemod)
  cards.value = pick(known.codefling).flatMap((plugin, index) => [
    { ...plugin, source: 'Codefling' as const },
    ...(oxidemod[index] ? [{ ...oxidemod[index], source: 'OxideMod' as const }] : []),
  ])
  await nextTick()
  track.value?.scrollTo({ left: 0, behavior: 'instant' })
  measure()
}

function measure() {
  const element = track.value
  if (!element) return
  atStart.value = element.scrollLeft < 4
  atEnd.value = element.scrollLeft + element.clientWidth > element.scrollWidth - 4
}

function move(direction: 1 | -1) {
  const element = track.value
  if (!element) return
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  element.scrollBy({ left: direction * element.clientWidth * 0.85, behavior: calm ? 'instant' : 'smooth' })
}

// Loaded on its own, so pages without the carousel don't carry the list.
onMounted(async () => {
  try {
    known = (await import('@data/plugins.json')).default
    await shuffle()
  } catch {
    failed.value = true
  }
})
</script>

<template>
  <section v-if="!failed" class="showcase" aria-label="A few plugins, picked at random">
    <div class="bar">
      <p>A few popular ones, picked at random</p>
      <button class="button quiet small" type="button" @click="shuffle"><Shuffle :size="15" /> Show others</button>
      <button class="button small arrow" type="button" aria-label="Back" :disabled="atStart" @click="move(-1)"><ArrowLeft :size="16" /></button>
      <button class="button small arrow" type="button" aria-label="Forward" :disabled="atEnd" @click="move(1)"><ArrowRight :size="16" /></button>
    </div>
    <ul ref="track" @scroll.passive="measure">
      <li v-for="card in cards" :key="card.url">
        <a class="plain" :href="card.url" target="_blank" rel="noopener">
          <span class="picture" :class="{ icon: card.source === 'OxideMod' }">
            <span v-if="broken.has(card.image)" class="letter" aria-hidden="true">{{ card.name[0] }}</span>
            <img v-else :src="card.image" alt="" loading="lazy" referrerpolicy="no-referrer" @error="broken.add(card.image)" />
          </span>
          <span class="text">
            <strong>{{ card.name }}</strong>
            <span class="author">by {{ card.author }}</span>
            <span class="summary">{{ card.summary }}</span>
            <span class="source">{{ card.source }}<span>{{ card.paid ? 'Paid' : 'Free' }}</span></span>
          </span>
        </a>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.showcase {
  margin-top: 28px;
}

.bar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bar p {
  flex: 1;
  margin: 0;
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.4;
}

.bar .arrow {
  width: 32px;
  padding: 0;
}

.showcase ul {
  display: flex;
  gap: 12px;
  /* Holds the place until the cards are there. */
  min-height: 316px;
  max-width: none;
  margin: 12px 0 0;
  padding: 0 0 12px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
  scrollbar-width: thin;
  list-style: none;
}

.showcase li {
  flex: 0 0 min(248px, 78vw);
  margin: 0;
  scroll-snap-align: start;
}

.showcase a {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--panel);
  text-decoration: none;
  transition: border-color 0.2s;
}

.showcase a:hover {
  border-color: var(--line-strong);
}

.showcase a:focus-visible {
  outline-offset: -2px;
  border-radius: var(--radius-large);
}

.picture {
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--bg-sunken);
}

.picture img {
  width: 100%;
  height: 100%;
  margin: 0;
  border: 0;
  border-radius: 0;
  object-fit: cover;
}

/* OxideMod has small square icons. */
.picture.icon img {
  width: 72px;
  height: 72px;
  border-radius: var(--radius);
  object-fit: contain;
}

.letter {
  color: var(--faint);
  font-size: 44px;
  font-stretch: 116%;
  font-weight: 700;
}

.text {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 12px 14px;
  font-size: 14px;
  line-height: 1.45;
}

.text strong {
  overflow: hidden;
  font-size: 15.5px;
  font-weight: 620;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.showcase a:hover strong {
  color: var(--ember);
}

.author {
  color: var(--faint);
  font-size: 13px;
}

.summary {
  display: -webkit-box;
  margin: 8px 0 12px;
  overflow: hidden;
  color: var(--muted);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.source {
  display: flex;
  justify-content: space-between;
  margin-top: auto;
  color: var(--faint);
  font-size: 13px;
}
</style>
