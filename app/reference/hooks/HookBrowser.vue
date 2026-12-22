<script setup lang="ts">
import { ArrowLeft, Search } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useQuery } from '../lists/query'
import HookPanel from './HookPanel.vue'
import type { HookBrief } from './hook'
import { data as hooks } from './hooks.data'

const text = ref('')
const category = ref('')
const canChange = ref(false)
const carbonOnly = ref(false)
const opened = ref('')

const root = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const panel = ref<HTMLElement>()

const byName = new Map(hooks.map((hook) => [hook.name.toLowerCase(), hook]))
const categories = [...new Set(hooks.map((hook) => hook.category))].sort().map((name) => ({ name, count: hooks.filter((hook) => hook.category === name).length }))
const total = hooks.length

const writeQuery = useQuery((params) => {
  // The old site linked hooks as ?s=Name, sometimes with a variant in brackets.
  const old = params.get('s')?.replace(/ \[.*$/, '') ?? ''
  const wanted = params.get('hook') ?? (byName.has(old.toLowerCase()) ? old : '')
  const found = byName.get(wanted.toLowerCase())

  opened.value = found?.name ?? ''
  text.value = params.get('q') ?? (found ? '' : wanted || old)
  category.value = categories.find((x) => x.name === params.get('category'))?.name ?? ''
  canChange.value = params.has('returns')
  carbonOnly.value = params.has('carbon')
})

const addressOf = (hook: string) => ({ q: text.value.trim(), category: category.value, returns: canChange.value ? '1' : '', carbon: carbonOnly.value ? '1' : '', hook })
watch([text, category, canChange, carbonOnly], () => writeQuery(addressOf(opened.value)))

const spaced = (name: string) => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase()

function scoreOf(hook: HookBrief, needle: string, words: string[]) {
  const name = hook.name.toLowerCase()
  if (name === needle) return 100
  if (name.startsWith(needle)) return 80
  if (name.includes(needle)) return 60

  const title = spaced(hook.name)
  if (words.every((word) => title.includes(word))) return 50
  const all = `${title} ${hook.targets.toLowerCase()} ${hook.category.toLowerCase()} ${hook.summary.toLowerCase()}`
  if (words.every((word) => all.includes(word))) return words.some((word) => title.includes(word)) ? 30 : 10
  return 0
}

const allowed = computed(() => hooks.filter((hook) => (!category.value || hook.category === category.value) && (!canChange.value || hook.canChange) && (!carbonOnly.value || hook.carbonOnly)))

const groups = computed<{ name: string; hooks: HookBrief[] }[]>(() => {
  const query = text.value.trim().toLowerCase()
  if (query) {
    const needle = query.replace(/\s+/g, '')
    const words = query.split(/\s+/)
    const found = allowed.value
      .map((hook) => ({ hook, score: scoreOf(hook, needle, words) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.hook.name.length - b.hook.name.length)
    return found.length ? [{ name: '', hooks: found.map((x) => x.hook) }] : []
  }
  return categories.map(({ name }) => ({ name, hooks: allowed.value.filter((hook) => hook.category === name) })).filter((group) => group.hooks.length)
})

const count = computed(() => groups.value.reduce((sum, group) => sum + group.hooks.length, 0))
const openedHook = computed(() => byName.get(opened.value.toLowerCase()))

let listPosition = 0

function open(name: string) {
  if (!opened.value) listPosition = window.scrollY
  writeQuery(addressOf(name), true)
  opened.value = name
}

function close() {
  writeQuery(addressOf(''), true)
  opened.value = ''
}

// On a small screen the hook takes the place of the list.
watch(opened, async (name) => {
  await nextTick()
  panel.value?.scrollTo(0, 0)
  if (!matchMedia('(max-width: 1100px)').matches) return
  if (name) root.value?.scrollIntoView()
  else window.scrollTo(0, listPosition)
})

function clear() {
  text.value = ''
  category.value = ''
  canChange.value = false
  carbonOnly.value = false
  search.value?.focus()
}

function pickCategory(name: string) {
  category.value = name
  if (root.value && root.value.getBoundingClientRect().top < 0) root.value.scrollIntoView()
}

function moveFocus(event: KeyboardEvent, by: number) {
  const links = [...(root.value?.querySelectorAll<HTMLElement>('.list a') ?? [])]
  const index = links.indexOf(document.activeElement as HTMLElement)
  if (index + by < 0) search.value?.focus()
  else links[index + by]?.focus()
  event.preventDefault()
}

function openFirst() {
  const first = groups.value[0]?.hooks[0]
  if (first) open(first.name)
}
</script>

<template>
  <div ref="root" class="hooks" :class="{ 'is-open': openedHook }">
    <form class="bar" role="search" @submit.prevent="openFirst">
      <label class="search">
        <span class="sr-only">Find a hook</span>
        <Search :size="17" />
        <input ref="search" v-model="text" class="field" type="search" placeholder="player death, loot, BasePlayer.Die" autocomplete="off" spellcheck="false" @keydown.down="moveFocus($event, 1)" />
      </label>
      <label class="category">
        <span class="sr-only">Category</span>
        <select v-model="category" class="field">
          <option value="">All categories</option>
          <option v-for="x in categories" :key="x.name" :value="x.name">{{ x.name }} ({{ x.count }})</option>
        </select>
      </label>
      <label class="check"><input v-model="canChange" type="checkbox" /> Return value does something</label>
      <label class="check"><input v-model="carbonOnly" type="checkbox" /> Not in Oxide</label>
    </form>

    <div class="columns">
      <div class="list" @keydown.down="moveFocus($event, 1)" @keydown.up="moveFocus($event, -1)">
        <p class="count" aria-live="polite">{{ count === total ? `${total} hooks` : `${count} of ${total} hooks` }}</p>
        <p v-if="!count" class="none">No hook matches. Try another word, or <button type="button" @click="clear">clear the filters</button>.</p>
        <section v-for="group in groups" :key="group.name">
          <h2 v-if="group.name">{{ group.name }}</h2>
          <ul>
            <li v-for="hook in group.hooks" :key="hook.name">
              <!-- With a target, the router leaves the click to us. -->
              <a class="plain" :href="`/references/hooks/?hook=${hook.name}`" target="_self" :aria-current="hook.name === opened ? 'true' : undefined" @click.exact.prevent="open(hook.name)">
                <code>{{ hook.name }}</code>
                <span>{{ hook.summary || 'No description yet' }}</span>
              </a>
            </li>
          </ul>
        </section>
      </div>

      <div ref="panel" class="panel">
        <template v-if="openedHook">
          <button type="button" class="button small back" @click="close"><ArrowLeft :size="16" /> All hooks</button>
          <HookPanel :key="openedHook.name" :hook="openedHook" />
        </template>
        <div v-else class="start">
          <h2>Pick a hook</h2>
          <p>You get what it passes to your plugin, what returning a value does, and a method to paste.</p>
          <h3>Or start from a subject</h3>
          <ul>
            <li v-for="x in categories" :key="x.name">
              <button type="button" :aria-pressed="category === x.name" @click="pickCategory(category === x.name ? '' : x.name)">{{ x.name }} <small>{{ x.count }}</small></button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hooks {
  --bar-height: 72px;
  margin-top: 28px;
  scroll-margin-top: var(--bar);
}

.bar {
  position: sticky;
  top: var(--bar);
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  min-height: var(--bar-height);
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.search {
  position: relative;
  flex: 1 1 240px;
}

.search svg {
  position: absolute;
  top: 12px;
  left: 12px;
  color: var(--faint);
}

.search .field {
  padding-left: 38px;
}

.category {
  flex: 0 1 180px;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}

.check input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ember-deep);
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 0.7fr) minmax(0, 1fr);
  gap: 40px;
}

.list {
  min-width: 0;
  padding-bottom: 40px;
}

.count {
  margin-top: 16px;
  color: var(--faint);
  font-size: 13.5px;
}

.none button {
  text-decoration: underline;
  text-decoration-color: var(--ember);
  text-underline-offset: 3px;
}

.list section {
  content-visibility: auto;
  contain-intrinsic-size: auto 600px;
}

.list h2 {
  margin: 28px 0 6px;
  font-size: 16px;
}

.list ul {
  padding: 0;
  margin: 8px 0 0;
  list-style: none;
}

.list li {
  margin: 0;
  border-top: 1px solid var(--line);
}

.list a {
  display: block;
  padding: 9px 12px;
  line-height: 1.45;
}

.list a:hover {
  background: var(--surface);
}

.list a:focus-visible {
  outline-offset: -2px;
}

.list a[aria-current] {
  background: var(--raised);
  box-shadow: inset 2px 0 var(--ember);
}

.list code {
  padding: 0;
  background: none;
  font-size: 13.5px;
  font-weight: 560;
}

.list span {
  display: block;
  overflow: hidden;
  color: var(--muted);
  font-size: 13.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel {
  position: sticky;
  top: calc(var(--bar) + var(--bar-height));
  align-self: start;
  max-height: calc(100dvh - var(--bar) - var(--bar-height));
  padding: 24px 0 40px;
  overflow-y: auto;
  font-size: 15px;
  line-height: 1.5;
  scrollbar-width: thin;
}

.back {
  display: none;
  margin-bottom: 20px;
}

.start h2 {
  margin: 0;
  font-size: 21px;
}

.start > p {
  margin-top: 8px;
  color: var(--muted);
}

.start h3 {
  margin-top: 28px;
  font-size: 16px;
}

.start ul {
  columns: 3;
  padding: 0;
  margin: 10px 0 0;
  list-style: none;
}

.start li {
  margin: 0;
}

.start li button {
  padding: 4px 0;
  color: var(--muted);
  font-size: 14.5px;
}

.start li button:hover,
.start li button[aria-pressed='true'] {
  color: var(--ember);
}

.start small {
  color: var(--faint);
}

@media (max-width: 1100px) {
  .columns {
    display: block;
  }

  .hooks:not(.is-open) .panel,
  .hooks.is-open :is(.bar, .list) {
    display: none;
  }

  .panel {
    position: static;
    max-height: none;
    padding: 16px 0 0;
    overflow: visible;
  }

  .back {
    display: inline-flex;
  }
}

@media (max-width: 560px) {
  .bar {
    position: static;
  }

  .search,
  .category {
    flex-basis: 100%;
  }
}
</style>
