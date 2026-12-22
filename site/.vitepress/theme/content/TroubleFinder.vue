<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import { onMounted, ref, useTemplateRef, watch } from 'vue'

/**
 * A search box over the headings and text inside it. Paste a console line and the entry for it stays.
 * Every ### is an entry. Code in a heading is the message, with … where names and numbers go.
 */
interface Entry {
  elements: HTMLElement[]
  text: string
  /** The fixed parts of each message in the heading. */
  messages: string[][]
}

const query = ref('')
const found = ref<number | null>(null)
const list = useTemplateRef('list')
let entries: Entry[] = []
let titles: { element: HTMLElement; entries: Entry[] }[] = []

const clean = (text: string) => text.toLowerCase().replace(/[‘’`]/g, "'").replace(/\s+/g, ' ').trim()

onMounted(() => {
  for (const element of [...(list.value?.children ?? [])] as HTMLElement[]) {
    if (element.tagName === 'H2') titles.push({ element, entries: [] })
    else if (element.tagName === 'H3') {
      const messages = [...element.querySelectorAll('code')].map((code) => clean(code.textContent ?? '').split('…').map((x) => x.trim()).filter((x) => x.length > 2))
      const entry = { elements: [element], text: '', messages: messages.filter((x) => x.length) }
      entries.push(entry)
      titles.at(-1)?.entries.push(entry)
    } else if (titles.at(-1)?.entries.length) entries.at(-1)!.elements.push(element)
  }
  for (const entry of entries) entry.text = clean(entry.elements.map((x) => x.textContent).join(' '))
})

function matches(line: string) {
  // A console line holds a whole message. Its length tells the more exact of two apart.
  const exact = entries
    .map((entry) => ({ entry, score: Math.max(0, ...entry.messages.map((parts) => (parts.every((part) => line.includes(part)) ? parts.join('').length : 0))) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
  if (exact.length) return exact.filter((x) => x.score > exact[0].score * 0.6).map((x) => x.entry)

  const words = line.split(' ').filter((word) => word.length > 1)
  const all = entries.filter((entry) => words.every((word) => entry.text.includes(word)))
  if (all.length || words.length < 4) return all
  // Most of a longer line, for messages with names in unexpected places.
  return entries.filter((entry) => words.filter((word) => entry.text.includes(word)).length >= words.length * 0.7)
}

watch(query, (value) => {
  const line = clean(value)
  const shown = line ? matches(line) : entries
  for (const entry of entries) for (const element of entry.elements) element.hidden = !shown.includes(entry)
  for (const title of titles) title.element.hidden = !title.entries.some((entry) => shown.includes(entry))
  found.value = line ? shown.length : null
})
</script>

<template>
  <div class="finder">
    <div class="box">
      <Search :size="18" />
      <input v-model="query" class="field" type="text" aria-label="Paste a line from your console" placeholder="Paste a line from your console, or type a word" spellcheck="false" autocomplete="off" @keydown.esc="query = ''" />
      <button v-if="query" type="button" aria-label="Clear" @click="query = ''"><X :size="17" /></button>
    </div>
    <p class="count" role="status">
      <template v-if="found === 0">Nothing here matches. Try a shorter piece of it, or <a href="/help">ask us</a>.</template>
      <template v-else-if="found !== null">{{ found }} {{ found === 1 ? 'answer' : 'answers' }}</template>
    </p>
    <div ref="list"><slot /></div>
  </div>
</template>

<style scoped>
.finder {
  margin-top: 28px;
}

.box {
  position: sticky;
  top: calc(var(--bar) + 12px);
  z-index: 3;
  box-shadow: 0 0 0 12px var(--bg);
}

.box > svg {
  position: absolute;
  top: 15px;
  left: 15px;
  color: var(--faint);
  pointer-events: none;
}

.field {
  min-height: 48px;
  padding: 0 44px;
}

.box button {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: var(--muted);
}

.finder .count {
  min-height: 24px;
  margin-top: 10px;
  color: var(--muted);
  font-size: 14.5px;
}

.finder :deep(h2) {
  margin-top: 40px;
}

.finder :deep(h3) {
  padding-top: 22px;
  border-top: 1px solid var(--line);
  font-size: 16px;
  line-height: 1.6;
}

.finder :deep(h2 + h3) {
  margin-top: 20px;
}

.finder :deep(h3 code) {
  padding: 0;
  background: none;
  color: var(--text);
  font-size: 14.5px;
  font-weight: 500;
}
</style>
