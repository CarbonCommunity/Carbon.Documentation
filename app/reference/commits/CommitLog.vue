<script setup lang="ts">
import { RefreshCw, Search } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { useQuery } from '../lists/query'
import CommitHeatmap from './CommitHeatmap.vue'
import { dayName, dayOf, isDay, plural } from './days'
import { loadSaved, loadUpdate, type Commit, type History, type Update } from './source'

const PAGE = 60

const history = shallowRef<History>({ commits: [], repositories: [] })
const update = shallowRef<Update>()
const isPartial = ref(false)
const state = ref<'loading' | 'updating' | 'ready'>('loading')

const text = ref('')
const repository = ref('')
const branch = ref('')
const author = ref('')
const day = ref('')
const limit = ref(PAGE)

const writeQuery = useQuery((params) => {
  text.value = params.get('q') ?? params.get('s') ?? params.get('search') ?? ''
  repository.value = params.get('repo') ?? ''
  branch.value = repository.value ? (params.get('branch') ?? '') : ''
  author.value = params.get('author') ?? ''
  const wanted = params.get('day')
  day.value = isDay(wanted) ? wanted : ''
})

watch([text, repository, branch, author, day], () => {
  limit.value = PAGE
  writeQuery({ q: text.value.trim(), repo: repository.value, branch: branch.value, author: author.value, day: day.value })
})

function pickRepository(name: string, on = '') {
  repository.value = name
  branch.value = on
}

async function refresh(isForced = false) {
  state.value = 'updating'
  update.value = await loadUpdate(isPartial.value ? null : history.value, isForced)
  if (update.value.commits.length) history.value = update.value
  state.value = 'ready'
}

onMounted(async () => {
  const saved = await loadSaved().catch(() => null)
  if (saved) history.value = saved
  isPartial.value = !saved
  await refresh()
})

const words = computed(() => text.value.toLowerCase().split(/\s+/).filter(Boolean))
const matches = (commit: Commit) =>
  (!repository.value || commit.repository === repository.value) &&
  (!branch.value || commit.branches.includes(branch.value)) &&
  (!author.value || commit.author === author.value) &&
  words.value.every((word) => commit.sha.startsWith(word) || `${commit.title}\n${commit.body}\n${commit.author}\n${commit.branches.join('\n')}`.toLowerCase().includes(word))

const found = computed(() => history.value.commits.filter(matches))
const perDay = computed(() => {
  const counts = new Map<string, number>()
  for (const commit of found.value) counts.set(dayOf(commit.time), (counts.get(dayOf(commit.time)) ?? 0) + 1)
  return counts
})
const shown = computed(() => (day.value ? found.value.filter((commit) => dayOf(commit.time) === day.value) : found.value))

const days = computed(() => {
  const groups: { day: string; commits: Commit[] }[] = []
  for (const commit of shown.value.slice(0, limit.value)) {
    const day = dayOf(commit.time)
    if (groups.at(-1)?.day !== day) groups.push({ day, commits: [] })
    groups.at(-1)!.commits.push(commit)
  }
  return groups
})

const totals = computed(() => {
  const month = Date.now() - 30 * 86_400_000
  return [
    { name: 'commits', value: shown.value.length },
    { name: 'in the last 30 days', value: shown.value.filter((x) => x.time.getTime() > month).length },
    { name: 'people', value: new Set(shown.value.map((x) => x.author)).size },
    { name: 'branches with work on them', value: new Set(shown.value.flatMap((x) => x.branches.map((name) => `${x.repository}/${name}`))).size },
  ]
})

const authors = computed(() => {
  const counts = new Map<string, number>()
  for (const commit of history.value.commits) {
    if (!repository.value || commit.repository === repository.value) counts.set(commit.author, (counts.get(commit.author) ?? 0) + 1)
  }
  if (author.value && !counts.has(author.value)) counts.set(author.value, 0)
  return [...counts].sort((a, b) => b[1] - a[1])
})

const current = computed(() => history.value.repositories.find((x) => x.name === repository.value))
const branches = computed(() => {
  if (!current.value) return []
  const counts = new Map<string, number>([...current.value.branches.keys()].map((name) => [name, 0]))
  for (const commit of history.value.commits) {
    if (commit.repository !== repository.value) continue
    for (const name of commit.branches) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const main = current.value.defaultBranch
  return [...counts].sort(([a, x], [b, y]) => Number(b === main) - Number(a === main) || y - x)
})
const isMerged = computed(() => branches.value.some(([name, count]) => name === branch.value && !count))

const hasFilters = computed(() => Boolean(text.value || repository.value || author.value || day.value))
function clear() {
  text.value = repository.value = branch.value = author.value = day.value = ''
}

const status = computed(() => {
  if (state.value !== 'ready' || !update.value) return 'Asking GitHub for new commits'
  const { failed, skipped } = update.value
  if (failed.length) return `GitHub didn’t answer for ${failed.join(', ')}. ${history.value.commits.length ? 'New commits may be missing.' : 'It allows 60 requests an hour, so try again later.'}`
  if (skipped) return `${plural(skipped, 'branch').replace(/branchs$/, 'branches')} left out, GitHub allows 60 requests an hour`
  return isPartial.value ? 'The newest 300 commits of each repository, from GitHub' : 'Up to date with GitHub'
})

const urlOf = (commit: Commit) => `https://github.com/CarbonCommunity/${commit.repository}/commit/${commit.sha}`
const timeOf = (commit: Commit) => commit.time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="commits">
    <p class="status">
      <span role="status">{{ status }}</span>
      <button type="button" class="button quiet small" :disabled="state !== 'ready'" @click="refresh(true)"><RefreshCw :size="15" /> Check again</button>
    </p>

    <template v-if="history.commits.length">
      <dl class="totals">
        <div v-for="x in totals" :key="x.name">
          <dt>{{ x.name }}</dt>
          <dd>{{ x.value.toLocaleString('en-GB') }}</dd>
        </div>
      </dl>

      <CommitHeatmap v-model="day" :counts="perDay" />

      <form role="search" @submit.prevent>
        <label class="search">
          <span class="sr-only">Find a commit</span>
          <Search :size="17" />
          <input v-model="text" class="field" type="search" placeholder="Message, person, branch or commit ID" autocomplete="off" spellcheck="false" />
        </label>
        <label>
          <span class="sr-only">Repository</span>
          <select class="field" :value="repository" @change="pickRepository(($event.target as HTMLSelectElement).value)">
            <option value="">All repositories</option>
            <option v-for="x in history.repositories" :key="x.name">{{ x.name }}</option>
          </select>
        </label>
        <label>
          <span class="sr-only">Branch</span>
          <select v-model="branch" class="field" :disabled="!repository" :title="repository ? undefined : 'Pick a repository first'">
            <option value="">All branches</option>
            <option v-for="[name, count] in branches" :key="name" :value="name">{{ name }} ({{ count }})</option>
          </select>
        </label>
        <label>
          <span class="sr-only">Person</span>
          <select v-model="author" class="field">
            <option value="">Everyone</option>
            <option v-for="[name, count] in authors" :key="name" :value="name">{{ name }} ({{ count }})</option>
          </select>
        </label>
      </form>

      <p v-if="hasFilters" class="filtered">
        <span
          >{{ plural(shown.length, 'commit') }}<template v-if="day"> on {{ dayName(day) }}</template></span
        >
        <button type="button" class="button small" @click="clear">Clear the filters</button>
      </p>
      <p v-if="isMerged" class="note">Everything on {{ branch }} is also on {{ current?.defaultBranch }}, so it shows there.</p>
      <p v-else-if="branch && branch !== current?.defaultBranch" class="note">Only what {{ branch }} has and {{ current?.defaultBranch }} doesn’t.</p>
      <p v-if="!shown.length && !isMerged" class="note">No commit matches.</p>

      <section v-for="group in days" :key="group.day">
        <h2>{{ dayName(group.day) }}</h2>
        <ol>
          <li v-for="commit in group.commits" :key="commit.sha">
            <time :datetime="commit.time.toISOString()">{{ timeOf(commit) }}</time>
            <div class="what">
              <a :href="urlOf(commit)" target="_blank" rel="noopener">{{ commit.title || 'No message' }}</a>
              <p class="meta">
                <button type="button" :title="`Only ${commit.author}`" @click="author = commit.author">{{ commit.author }}</button>
                <button type="button" :title="`Only ${commit.repository}`" @click="pickRepository(commit.repository)">{{ commit.repository }}</button>
                <button v-for="name in commit.branches.slice(0, 2)" :key="name" type="button" class="branch" :title="`Only ${name}`" @click="pickRepository(commit.repository, name)">{{ name }}</button>
                <span v-if="commit.branches.length > 2" :title="commit.branches.slice(2).join(', ')">and {{ commit.branches.length - 2 }} more</span>
              </p>
              <details v-if="commit.body">
                <summary>More</summary>
                <pre>{{ commit.body }}</pre>
              </details>
            </div>
            <span class="sha"
              ><code>{{ commit.sha.slice(0, 7) }}</code
              ><CopyButton :text="commit.sha" :label="`Copy the ID of ${commit.title}`"
            /></span>
          </li>
        </ol>
      </section>

      <button v-if="limit < shown.length" type="button" class="button more" @click="limit += PAGE * 2">Show older commits</button>
    </template>
    <p v-else-if="state === 'ready'">Nothing to show right now. The same list is on <a href="https://github.com/CarbonCommunity/Carbon/commits" target="_blank" rel="noopener">GitHub</a>.</p>
  </div>
</template>

<style scoped>
.status {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  min-height: 32px;
  color: var(--faint);
  font-size: 14px;
}

.totals {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 24px;
  margin-top: 24px;
}

.totals > div {
  display: flex;
  flex-direction: column-reverse;
  justify-content: flex-end;
  padding-top: 12px;
  border-top: 2px solid var(--line-strong);
}

.totals dd {
  margin: 0;
  font-size: clamp(26px, 3.2vw, 38px);
  font-stretch: 114%;
  font-weight: 680;
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
  letter-spacing: -0.025em;
}

.totals dt {
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.4;
}

form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(3, 180px);
  gap: 10px 14px;
  margin-top: 32px;
}

.search {
  position: relative;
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

.field:disabled {
  opacity: 0.5;
}

.filtered {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  align-items: center;
}

.note {
  color: var(--muted);
}

h2 {
  margin-top: 36px;
  font-size: 17px;
}

ol {
  padding: 0;
  margin: 8px 0 0;
  border-top: 1px solid var(--line-strong);
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: start;
  margin: 0;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}

time,
.sha {
  color: var(--faint);
  font-size: 13.5px;
  font-variant-numeric: tabular-nums;
  line-height: 26px;
}

.sha {
  display: flex;
  align-items: center;
  height: 26px;
}

.sha code {
  padding: 0;
  background: none;
}

.commits .what > a {
  font-size: 15.5px;
  font-weight: 540;
  line-height: 1.55;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.commits .what > a:hover {
  color: var(--ember);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 14px;
  margin: 0;
  color: var(--faint);
  font-size: 13.5px;
}

.meta button {
  color: var(--muted);
}

.meta button:hover {
  color: var(--ember);
}

.meta .branch {
  font-family: var(--mono);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

summary {
  width: fit-content;
  color: var(--faint);
  font-size: 13.5px;
  cursor: pointer;
}

details pre {
  margin: 6px 0 4px;
  padding-left: 14px;
  border-left: 2px solid var(--line-strong);
  color: var(--muted);
  font: 14px/1.6 var(--font);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.more {
  margin-top: 28px;
}

@media (max-width: 1100px) {
  form {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .search {
    grid-column: 1 / -1;
  }
}

@media (max-width: 640px) {
  .totals {
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }

  form {
    grid-template-columns: minmax(0, 1fr);
  }

  li {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  time {
    display: none;
  }
}
</style>
