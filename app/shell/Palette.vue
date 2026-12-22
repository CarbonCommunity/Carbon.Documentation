<script setup lang="ts">
import { BookOpen, Box, Braces, CornerDownLeft, ExternalLink, Search, Terminal, Webhook } from '@lucide/vue'
import MiniSearch from 'minisearch'
import { useRouter } from 'vitepress'
import { computed, nextTick, ref, shallowRef, watch, type Component } from 'vue'
import type { Entry } from '../lib/lookup.data'
import { palette } from '../lib/palette'
import { audienceOf, prefs } from '../lib/prefs'

interface Result {
  title: string
  detail: string
  link: string
  icon: Component
  kind: string
  score: number
}

const KINDS: Record<Entry['k'], [name: string, icon: Component]> = {
  module: ['Module', Box],
  command: ['Command', Terminal],
  switch: ['Switch', Terminal],
  hook: ['Hook', Webhook],
  type: ['API', Braces],
}

const SUGGESTIONS = {
  owner: [
    ['Install Carbon', '/owners/install'],
    ['Add your first plugin', '/owners/plugins'],
    ['Give players permissions', '/owners/permissions'],
    ['Move from Oxide', '/owners/from-oxide'],
    ['Fix a problem', '/owners/troubleshooting'],
  ],
  developer: [
    ['Write your first plugin', '/devs/first-plugin'],
    ['Hooks', '/devs/hooks'],
    ['Recipes', '/devs/recipes'],
    ['API reference', '/api/'],
    ['Commands', '/devs/commands'],
  ],
} as const

const router = useRouter()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const selected = ref(0)

const pages = shallowRef<MiniSearch>()
const entries = shallowRef<Entry[]>([])
const hasFailed = ref(false)

async function load() {
  try {
    const [index, lookup] = await Promise.all([import('@localSearchIndex').then((x) => x.default.root()), import('../lib/lookup.data')])
    pages.value = MiniSearch.loadJSON(index.default, { fields: ['title', 'titles', 'text'], storeFields: ['title', 'titles'] })
    entries.value = (lookup as unknown as { data: Entry[] }).data
  } catch {
    hasFailed.value = true
  }
}
load()

const query = computed(() => palette.query.trim())

/** Pages in the way the reader looks at the site come first. */
const audienceBoost = (link: string) => {
  const audience = audienceOf(link)
  return audience && audience !== prefs.audience ? 0.55 : 1
}

function searchPages(text: string): Result[] {
  const found = pages.value?.search(text, { prefix: true, fuzzy: 0.15, boost: { title: 5, titles: 2 }, combineWith: 'AND' }) ?? []
  return found.slice(0, 40).map((x) => {
    const titles = (x.titles as string[]).filter(Boolean)
    const isPage = titles.length === 0
    return { title: x.title, detail: titles.join(' › ') || (audienceOf(x.id) === 'developer' ? 'Developer guide' : 'Guide'), link: x.id, icon: BookOpen, kind: 'Guide', score: x.score * audienceBoost(x.id) * (isPage ? 1.5 : 1) }
  })
}

function searchEntries(text: string): Result[] {
  const needle = text.toLowerCase()
  const results: Result[] = []

  for (const entry of entries.value) {
    const name = entry.n.toLowerCase()
    const at = name.indexOf(needle)
    let score = 0
    let member: string | undefined

    if (name === needle) score = 120
    else if (at === 0) score = 70 - name.length * 0.4
    else if (at > 0) score = (/[.\s_]/.test(name[at - 1]) ? 48 : 30) - name.length * 0.2
    else if (needle.length > 3 && entry.d.toLowerCase().includes(needle)) score = 10

    if (score < 60 && needle.length > 3 && entry.m) {
      const lowered = needle.split('.').at(-1)!
      member = lowered.length > 2 ? entry.m.find((x) => x.toLowerCase() === lowered) : undefined
      if (member) score = Math.max(score, 55)
    }

    if (score <= 0) continue
    const isDeveloper = entry.k === 'type' || entry.k === 'hook'
    if (isDeveloper && prefs.audience === 'owner') score *= 0.5
    if (entry.k === 'module') score *= 1.3
    const [kind, icon] = KINDS[entry.k]
    results.push({ title: member ? `${entry.n}.${member}` : entry.n, detail: entry.d, link: member ? `${entry.l}#${member.toLowerCase()}` : entry.l, icon, kind, score })
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 12)
}

const results = computed<Result[]>(() => {
  const text = query.value
  if (!text) return SUGGESTIONS[prefs.audience].map(([title, link]) => ({ title, link, detail: '', icon: BookOpen, kind: '', score: 0 }))

  const found = [...searchPages(text), ...searchEntries(text)].sort((a, b) => b.score - a.score)
  const encoded = encodeURIComponent(text)
  return [
    ...found.slice(0, 14),
    { title: `Find “${text}” in Rust items`, detail: 'Opens Rustlas', link: `https://rustlas.com/public/items?q=${encoded}`, icon: ExternalLink, kind: '', score: 0 },
    { title: `Find “${text}” in Rust commands`, detail: 'Opens Rustlas', link: `https://rustlas.com/public/commands?q=${encoded}`, icon: ExternalLink, kind: '', score: 0 },
  ]
})

watch(query, () => (selected.value = 0))
watch(
  () => palette.isOpen,
  async (open) => {
    if (!open) return dialog.value?.close()
    await nextTick()
    if (!dialog.value?.open) dialog.value?.showModal()
    selected.value = 0
    input.value?.select()
  },
  { immediate: true }
)

function move(by: number) {
  selected.value = (selected.value + by + results.value.length) % results.value.length
  nextTick(() => list.value?.children[selected.value]?.scrollIntoView({ block: 'nearest' }))
}

function open(result: Result | undefined) {
  if (!result) return
  palette.isOpen = false
  if (result.link.startsWith('http')) window.open(result.link, '_blank', 'noopener')
  else router.go(result.link)
}
</script>

<template>
  <dialog ref="dialog" aria-label="Search" @close="palette.isOpen = false" @mousedown.self="palette.isOpen = false">
    <div class="box" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="open(results[selected])">
      <label class="input">
        <Search :size="18" />
        <input
          ref="input"
          v-model="palette.query"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          :aria-activedescendant="`palette-${selected}`"
          :placeholder="prefs.audience === 'developer' ? 'Search guides, hooks, API…' : 'Search guides, commands, modules…'"
          autocomplete="off"
          spellcheck="false"
        />
        <kbd>Esc</kbd>
      </label>
      <p v-if="hasFailed" class="note">Search couldn’t load. Reload the page to try again.</p>
      <ul id="palette-results" ref="list" role="listbox">
        <li v-for="(result, index) in results" :id="`palette-${index}`" :key="result.link + result.title" role="option" :aria-selected="index === selected" @mousemove="selected = index" @click="open(result)">
          <component :is="result.icon" :size="17" />
          <span class="text"
            ><b>{{ result.title }}</b
            ><small v-if="result.detail">{{ result.detail }}</small></span
          >
          <em v-if="result.kind">{{ result.kind }}</em>
          <CornerDownLeft v-if="index === selected" :size="15" class="enter" />
        </li>
      </ul>
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(660px, calc(100vw - 24px));
  max-height: none;
  margin: 11vh auto 0;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 32px 90px rgb(0 0 0 / 0.6);
}

dialog::backdrop {
  background: rgb(10 9 9 / 0.7);
}

.input {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  color: var(--faint);
}

input {
  flex: 1;
  min-width: 0;
  height: 56px;
  border: 0;
  outline: 0;
  background: none;
  color: var(--text);
  font-size: 17px;
}

input::placeholder {
  color: var(--faint);
}

.note {
  padding: 14px 18px 0;
  color: var(--warn);
}

ul {
  max-height: min(56vh, 520px);
  padding: 8px;
  overflow-y: auto;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border-radius: var(--radius);
  color: var(--faint);
  cursor: pointer;
}

li[aria-selected='true'] {
  background: var(--raised);
}

li > svg {
  flex: none;
}

.text {
  flex: 1;
  min-width: 0;
}

b,
small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

b {
  color: var(--text);
  font-size: 15px;
  font-weight: 560;
  line-height: 1.4;
}

small {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.4;
}

em {
  font-size: 12.5px;
  font-style: normal;
}

.enter {
  color: var(--ember);
}
</style>
