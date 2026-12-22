<script setup lang="ts">
import { onContentUpdated } from '../lib/page'
import { onBeforeUnmount, onMounted, ref } from 'vue'

interface Heading {
  id: string
  text: string
  level: number
}

const headings = ref<Heading[]>([])
const active = ref('')
let elements: HTMLElement[] = []

function collect() {
  elements = [...document.querySelectorAll<HTMLElement>('.prose :is(h2, h3)[id]')].filter((x) => x.offsetParent !== null)
  headings.value = elements.map((x) => ({
    id: x.id,
    text: [...x.childNodes]
      .filter((n) => !(n instanceof Element && n.matches('.header-anchor, .tag, .sr-only')))
      .map((n) => n.textContent)
      .join('')
      .trim(),
    level: Number(x.tagName[1]),
  }))
  update()
}

function update() {
  const line = 110
  const atEnd = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4
  const current = atEnd ? elements.at(-1) : elements.findLast((x) => x.getBoundingClientRect().top <= line)
  active.value = current?.id ?? ''
}

// Picking another setup hides and shows headings.
let observer: MutationObserver | undefined

onContentUpdated(() => requestAnimationFrame(collect))
onMounted(() => {
  collect()
  addEventListener('scroll', update, { passive: true })
  observer = new MutationObserver(() => requestAnimationFrame(collect))
  observer.observe(document.documentElement, { attributeFilter: ['data-os', 'data-edition', 'data-audience'] })
})
onBeforeUnmount(() => {
  removeEventListener('scroll', update)
  observer?.disconnect()
})
</script>

<template>
  <nav v-if="headings.length > 1" class="outline" aria-label="On this page">
    <p>On this page</p>
    <a v-for="heading in headings" :key="heading.id" :href="`#${heading.id}`" :class="{ sub: heading.level === 3 }" :aria-current="heading.id === active ? 'location' : undefined">{{ heading.text }}</a>
  </nav>
</template>

<style scoped>
.outline {
  padding: 44px 0 40px;
  overflow-y: auto;
  scrollbar-width: none;
}

p {
  margin-bottom: 8px;
  color: var(--muted);
  font-size: 13px;
}

a {
  display: block;
  padding: 3px 0;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
  transition: color 0.12s;
}

a.sub {
  padding-left: 14px;
}

a:hover {
  color: var(--text);
}

a[aria-current] {
  color: var(--ember);
}
</style>
