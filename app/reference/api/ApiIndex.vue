<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, ref, shallowRef } from 'vue'
import type { Entry } from '../../lib/lookup.data'
import { useQuery } from '../lists/query'
import { data } from './api.data'

const query = ref('')
const entries = shallowRef<Entry[]>()
const hasFailed = ref(false)

/** Member names are only needed once somebody searches. */
async function load() {
  if (entries.value) return
  try {
    const { data } = (await import('../../lib/lookup.data')) as unknown as { data: Entry[] }
    entries.value = data.filter((x) => x.k === 'type')
    hasFailed.value = false
  } catch {
    hasFailed.value = true
  }
}

interface Result {
  text: string
  owner?: string
  detail: string
  link: string
  score: number
}

const LIMIT = 60

const results = computed(() => {
  const text = query.value.trim().toLowerCase()
  if (!text) return []

  // "permission.has" looks for members with "has" on types with "permission".
  const dot = text.lastIndexOf('.')
  const [owner, member] = dot > 0 ? [text.slice(0, dot), text.slice(dot + 1)] : ['', text]
  const rank = (name: string, needle: string) => (name === needle ? 100 : name.startsWith(needle) ? 60 : name.includes(needle) ? 30 : 0)

  const found: Result[] = []
  for (const type of entries.value ?? []) {
    const name = type.n.toLowerCase()
    const own = Math.max(rank(name, text), rank(name.split('.').at(-1)!, text) - 5)
    if (own > 0) found.push({ text: type.n, detail: type.d, link: type.l, score: own + 5 - name.length * 0.1 })
    if (member.length < 2 || (owner && !name.includes(owner))) continue
    for (const x of type.m ?? []) {
      const score = rank(x.toLowerCase(), member)
      if (score > 0) found.push({ text: x, owner: type.n, detail: '', link: `${type.l}#${x.toLowerCase()}`, score: score - x.length * 0.1 - type.n.length * 0.05 })
    }
  }
  return found.sort((a, b) => b.score - a.score)
})

useQuery((params) => {
  query.value = params.get('q') ?? ''
  if (query.value) load()
})
</script>

<template>
  <div class="api-index">
    <label class="search">
      <span class="sr-only">Find a type or member</span>
      <Search :size="18" />
      <input v-model="query" type="search" class="field" placeholder="Find a type or member, like CreateButton or Permission" autocomplete="off" spellcheck="false" @focus="load" @input="load" />
    </label>

    <div v-if="query.trim()" class="results" aria-live="polite">
      <p v-if="hasFailed">The list couldn’t load. Reload the page to try again.</p>
      <p v-else-if="!entries">Loading names…</p>
      <p v-else-if="!results.length">Nothing in Carbon is called “{{ query.trim() }}”. Hooks have <a href="/references/hooks/">their own list</a>, and Rust’s own types are not part of this reference.</p>
      <template v-else>
        <p class="amount">{{ results.length > LIMIT ? `The best ${LIMIT} of ${results.length}` : `${results.length} found` }}</p>
        <ul>
          <li v-for="result in results.slice(0, LIMIT)" :key="result.link + result.text">
            <a class="plain" :href="result.link">
              <code><span v-if="result.owner" class="owner">{{ result.owner }}.</span>{{ result.text }}</code>
              <span>{{ result.detail }}</span>
            </a>
          </li>
        </ul>
      </template>
    </div>

    <template v-else>
      <section>
        <h2 id="start">Start with these</h2>
        <ul class="start">
          <li v-for="type in data.start" :key="type.slug">
            <a class="plain" :href="`/api/${type.slug}`"
              ><code>{{ type.name }}</code></a
            >
            <span>{{ type.text }}</span>
            <span v-if="type.isOxide" class="tag">Not in Vanilla</span>
          </li>
        </ul>
      </section>

      <section v-for="group in data.groups" :key="group.id">
        <h2 :id="group.id">
          {{ group.title }} <span class="count">{{ group.types.length }}</span>
        </h2>
        <p>{{ group.text }}</p>
        <details :open="group.types.length <= 40">
          <summary>{{ group.types.length }} types</summary>
          <ul class="types">
            <li v-for="[name, slug, kind, namespace, summary] in group.types" :key="slug">
              <a class="plain" :href="`/api/${slug}`" :title="summary || undefined"
                ><code>{{ name }}</code></a
              >
              <small>{{ kind === 'class' ? '' : `${kind} in ` }}{{ namespace || 'global' }}</small>
            </li>
          </ul>
        </details>
      </section>
    </template>
  </div>
</template>

<style scoped>
.search {
  position: relative;
  display: block;
  margin-top: 28px;
}

.search svg {
  position: absolute;
  top: 16px;
  left: 16px;
  color: var(--faint);
  pointer-events: none;
}

.search .field {
  min-height: 50px;
  padding-left: 46px;
  font-size: 16px;
}

h2 .count {
  margin-left: 4px;
  color: var(--faint);
  font-size: 0.72em;
  font-weight: 500;
}

h2 + p {
  margin-top: 8px;
  color: var(--muted);
}

.api-index code {
  padding: 0;
  background: none;
  font-size: 14px;
}

ul {
  padding: 0;
  list-style: none;
}

.start li {
  display: grid;
  grid-template-columns: minmax(0, 15rem) minmax(0, 1fr) auto;
  gap: 2px 20px;
  align-items: baseline;
  margin: 0;
  padding: 10px 0;
  border-top: 1px solid var(--line);
}

.start code {
  color: var(--text);
}

.start li > span:not(.tag) {
  color: var(--muted);
  font-size: 15px;
}

a:hover code,
a:hover code .owner {
  color: var(--ember);
}

summary {
  margin-top: 12px;
  color: var(--muted);
  font-size: 15px;
  cursor: pointer;
}

details[open] summary {
  margin-bottom: 4px;
}

.types {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
  gap: 0 28px;
  margin-top: 10px;
}

.types li {
  margin: 0;
  padding: 8px 0;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}

.types small {
  display: block;
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.5;
}

.results {
  min-height: 60vh;
}

.results .amount {
  color: var(--faint);
  font-size: 14px;
}

.results ul {
  margin-top: 8px;
}

.results li {
  margin: 0;
}

.results li a {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 2px 24px;
  padding: 10px 0;
  border-top: 1px solid var(--line);
}

.results li a > span {
  color: var(--muted);
  font-size: 14.5px;
}

.results a > code {
  overflow-wrap: anywhere;
}

.owner {
  color: var(--faint);
}

@media (max-width: 640px) {
  .start li,
  .results li a {
    grid-template-columns: minmax(0, 1fr);
  }

  .start .tag {
    justify-self: start;
  }
}
</style>
