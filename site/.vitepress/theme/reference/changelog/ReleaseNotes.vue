<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import ReleaseLine from '../../content/ReleaseLine.vue'
import { useQuery } from '../lists/query'
import RichText from '../lists/RichText'
import { data as releases } from './releases.data'

const TYPES = [
  { id: 0, slug: 'added', name: 'Added' },
  { id: 1, slug: 'updated', name: 'Updated' },
  { id: 3, slug: 'fixed', name: 'Fixed' },
  { id: 2, slug: 'removed', name: 'Removed' },
  { id: 4, slug: 'other', name: 'Other' },
]

const type = ref('')
const text = ref('')

const writeQuery = useQuery((params) => {
  type.value = TYPES.find((x) => x.slug === params.get('type'))?.slug ?? ''
  text.value = params.get('q') ?? ''
})
watch([type, text], () => writeQuery({ type: type.value, q: text.value.trim() }))

const shown = computed(() => {
  const words = text.value.toLowerCase().split(/\s+/).filter(Boolean)
  const types = TYPES.filter((x) => !type.value || x.slug === type.value)
  return releases
    .map((release) => ({
      ...release,
      groups: types.map((x) => ({ ...x, changes: release.changes.filter((change) => change.type === x.id && words.every((word) => change.text.toLowerCase().includes(word))) })).filter((group) => group.changes.length),
    }))
    .filter((release) => release.groups.length)
})
const count = computed(() => shown.value.reduce((sum, release) => sum + release.groups.reduce((n, group) => n + group.changes.length, 0), 0))

const dateOf = (date: string) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

function jump(event: Event) {
  const select = event.target as HTMLSelectElement
  location.hash = select.value
  select.value = ''
}
</script>

<template>
  <div class="notes">
    <ReleaseLine class="current" />
    <form role="search" @submit.prevent>
      <label class="search">
        <span class="sr-only">Find a change</span>
        <Search :size="17" />
        <input v-model="text" class="field" type="search" placeholder="vanish, permissions, c.reload" autocomplete="off" spellcheck="false" />
      </label>
      <label>
        <span class="sr-only">Go to a version</span>
        <select class="field jump" @change="jump">
          <option value="">Go to a version</option>
          <option v-for="release in shown" :key="release.version" :value="release.version">{{ release.version }}</option>
        </select>
      </label>
      <div class="segments" role="group" aria-label="Kind of change">
        <button type="button" :aria-pressed="!type" @click="type = ''">All</button>
        <button v-for="x in TYPES" :key="x.slug" type="button" :aria-pressed="type === x.slug" @click="type = x.slug">{{ x.name }}</button>
      </div>
    </form>
    <p class="count" aria-live="polite">{{ count.toLocaleString('en-GB') }} changes in {{ shown.length }} {{ shown.length === 1 ? 'release' : 'releases' }}</p>

    <section v-for="release in shown" :key="release.version">
      <header>
        <h2 :id="release.version">
          {{ release.version }} <a class="header-anchor" :href="`#${release.version}`" :aria-label="`Link to ${release.version}`">#</a>
        </h2>
        <p>
          <time v-if="release.date" :datetime="release.date">{{ dateOf(release.date) }}</time>
          <a v-if="release.link" :href="release.link" target="_blank" rel="noopener">Code on GitHub</a>
        </p>
      </header>
      <div v-for="group in release.groups" :key="group.id" class="group">
        <h3>{{ group.name }}</h3>
        <ul>
          <li v-for="(change, index) in group.changes" :key="index"><RichText :text="change.text" /><small v-if="change.by"> by {{ change.by.join(', ') }}</small></li>
        </ul>
      </div>
    </section>
    <p v-if="!shown.length">No change matches. Try another word or pick All.</p>
  </div>
</template>

<style scoped>
.notes {
  margin-top: 20px;
}

/* Its link leads to this page. */
.current :deep(a) {
  display: none;
}

form {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: center;
  margin-top: 24px;
}

.search {
  position: relative;
  flex: 1 1 260px;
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

.jump {
  width: 190px;
}

.segments {
  flex-wrap: wrap;
}

.count {
  color: var(--faint);
  font-size: 13.5px;
}

section {
  display: grid;
  gap: 20px;
  padding: 32px 0;
  border-top: 1px solid var(--line);
}

.count + section {
  margin-top: 20px;
}

header {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  align-items: baseline;
}

h2 {
  margin: 0;
}

header p {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  margin: 0;
  color: var(--muted);
  font-size: 14.5px;
}

.group {
  display: grid;
  grid-template-columns: 100px minmax(0, 1fr);
  gap: 24px;
}

h3 {
  margin: 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.7;
}

ul {
  max-width: 48rem;
  padding: 0;
  margin: 0;
  list-style: none;
}

li {
  font-size: 15.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

small {
  color: var(--faint);
  font-size: 13.5px;
}

@media (max-width: 640px) {
  .group {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }

  .jump {
    width: 100%;
  }

  form > label {
    flex: 1 1 100%;
  }
}
</style>
