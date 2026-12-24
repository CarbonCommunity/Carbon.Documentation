<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, inject, ref } from 'vue'
import { editorKey } from '../editor'
import { fit, wordsOf } from './find'
import { KEY_GROUPS } from './keys'

const { commands } = inject(editorKey)!
const query = ref('')

/** The keys of commands go to the group of what they are about, after the ones that are always there. */
const groups = computed(() => {
  const out = new Map(KEY_GROUPS.map((x) => [x.name, [...x.keys]]))
  for (const { key, kind, name, about } of commands.all.value) {
    if (!key) continue
    const group = kind === 'Tool' ? 'Tools' : kind
    if (!out.has(group)) out.set(group, [])
    out.get(group)!.push([key, about ? `${name}. ${about}` : name])
  }
  return [...out]
})
const found = computed(() => {
  const words = wordsOf(query.value)
  if (!words.length) return groups.value
  return groups.value.flatMap(([name, keys]) => {
    const some = keys.filter(([key, what]) => key.toLowerCase() === query.value.trim().toLowerCase() || fit(words, what.toLowerCase(), `${key} ${name}`.toLowerCase()))
    return some.length ? [[name, some] as const] : []
  })
})
</script>

<template>
  <div class="all">
    <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search keys, or what they do" aria-label="Search keys" /></div>
    <div class="panel-body">
      <section v-for="[name, keys] in found" :key="name">
        <h3>{{ name }}</h3>
        <dl><div v-for="[key, what] in keys" :key="key + what"><dt>{{ key }}</dt><dd>{{ what }}</dd></div></dl>
      </section>
      <p v-if="!found.length" class="note">No key does that. Ctrl K finds commands without one too.</p>
    </div>
  </div>
</template>

<style scoped>
.all {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.search {
  position: relative;
  flex: none;
  padding: 2px 8px 6px;
}

.search svg {
  position: absolute;
  top: 7px;
  left: 15px;
  color: var(--faint);
}

.search input.field.field.field {
  padding-left: 25px;
}

dl {
  display: grid;
  gap: 5px;
}

dl div {
  display: grid;
  grid-template-columns: 40% minmax(0, 1fr);
  gap: 12px;
}

dt {
  color: var(--listed);
}

dd {
  margin: 0;
  color: var(--muted);
}
</style>
