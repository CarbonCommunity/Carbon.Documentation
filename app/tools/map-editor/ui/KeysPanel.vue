<script setup lang="ts">
import { Search } from '@lucide/vue'
import { computed, ref } from 'vue'
import { fit, wordsOf } from './find'
import type { KeyGroup } from './keys'

const props = defineProps<{ groups: KeyGroup[]; /** Where else to look for something. */ elsewhere?: string }>()
const query = ref('')

const found = computed(() => {
  const words = wordsOf(query.value)
  if (!words.length) return props.groups
  return props.groups.flatMap(({ name, keys, note }) => {
    const some = keys.filter(([key, what]) => key.toLowerCase() === query.value.trim().toLowerCase() || fit(words, what.toLowerCase(), `${key} ${name}`.toLowerCase()))
    return some.length ? [{ name, keys: some, note }] : []
  })
})
</script>

<template>
  <div class="all">
    <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search keys, or what they do" aria-label="Search keys" /></div>
    <div class="panel-body">
      <section v-for="{ name, keys, note } in found" :key="name">
        <h3>{{ name }}</h3>
        <dl><div v-for="[key, what] in keys" :key="key + what"><dt>{{ key }}</dt><dd>{{ what }}</dd></div></dl>
        <p v-if="note" class="note">{{ note }}</p>
      </section>
      <p v-if="!found.length" class="note">No key does that. {{ elsewhere }}</p>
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
