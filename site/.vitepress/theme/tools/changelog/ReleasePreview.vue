<script setup lang="ts">
import { computed } from 'vue'
import { releaseDate } from '../../reference/changelog/dates'
import RichText from '../../reference/lists/RichText'
import { TYPES, type Draft } from './draft'
import { data as modules } from './moduleLinks.data'

/** Follows reference/changelog/ReleaseNotes.vue: same order, same text, same looks. */
const props = defineProps<{ draft: Draft; link: string | null }>()

const date = computed(() => {
  const day = releaseDate(props.draft.date, props.draft.version)
  return day && { day, text: new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) }
})

const toText = (message: string) =>
  message.trim().replace(/^\[(.+?) Module\] */, (_, name: string) => {
    const slug = modules[name.toLowerCase().replace(/[^a-z]/g, '')]
    return slug ? `[${name} module](/modules/${slug}): ` : `${name} module: `
  })

const groups = computed(() =>
  TYPES.map((type) => ({
    ...type,
    changes: props.draft.changes
      .filter((change) => change.message.trim() && (TYPES.some((x) => x.id === change.type) ? change.type : 4) === type.id)
      .map((change) => ({ id: change.id, text: toText(change.message), by: change.authors.split(',').map((name) => name.trim()).filter(Boolean).join(', ') })),
  })).filter((group) => group.changes.length)
)
</script>

<template>
  <article>
    <header>
      <h2>{{ draft.version || 'No version yet' }}</h2>
      <p>
        <time v-if="date" :datetime="date.day">{{ date.text }}</time>
        <a v-if="link" :href="link" target="_blank" rel="noopener">Code on GitHub</a>
      </p>
    </header>
    <div v-for="group in groups" :key="group.id" class="group">
      <h3>{{ group.name }}</h3>
      <ul>
        <li v-for="change in group.changes" :key="change.id"><RichText :text="change.text" /><small v-if="change.by"> by {{ change.by }}</small></li>
      </ul>
    </div>
    <p v-if="!groups.length" class="none">Changes show up here as you write them.</p>
  </article>
</template>

<style scoped>
article {
  display: grid;
  gap: 20px;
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

.none {
  margin: 0;
  color: var(--faint);
}

@media (max-width: 640px) {
  .group {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
}
</style>
