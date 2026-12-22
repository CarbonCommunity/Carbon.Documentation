<script setup lang="ts">
import { onMounted, ref, useTemplateRef, watch } from 'vue'

/** Search over the ### sections of the page inside it. Without JavaScript the sections are all there. */
const query = ref('')
const count = ref(-1)
const body = useTemplateRef('body')

let recipes: { elements: HTMLElement[]; words: string }[] = []
let groups: { heading: HTMLElement; recipes: number[] }[] = []

onMounted(() => {
  for (const element of Array.from(body.value?.children ?? []) as HTMLElement[]) {
    if (element.tagName === 'H2') {
      groups.push({ heading: element, recipes: [] })
      continue
    }
    if (element.tagName === 'H3') {
      groups.at(-1)?.recipes.push(recipes.length)
      recipes.push({ elements: [], words: '' })
    }
    const recipe = recipes.at(-1)
    if (!recipe) continue
    recipe.elements.push(element)
    recipe.words += ` ${element.textContent?.toLowerCase()}`
  }
  count.value = recipes.length
})

watch(query, (value) => {
  const words = value.toLowerCase().split(/\s+/).filter(Boolean)
  const found = recipes.map((recipe) => words.every((word) => recipe.words.includes(word)))
  recipes.forEach((recipe, index) => recipe.elements.forEach((element) => (element.hidden = !found[index])))
  groups.forEach((group) => (group.heading.hidden = !group.recipes.some((index) => found[index])))
  count.value = found.filter(Boolean).length
})
</script>

<template>
  <div class="search">
    <input
      v-model="query"
      class="field"
      type="search"
      placeholder="kit, cooldown, OnPlayerChat, Harmony..."
      aria-label="Search the recipes"
      spellcheck="false"
      autocomplete="off"
    />
    <p role="status">{{ count < 0 ? '' : count === 0 ? 'Nothing found' : `${count} ${count === 1 ? 'recipe' : 'recipes'}` }}</p>
  </div>
  <div ref="body" class="recipes"><slot /></div>
</template>

<style scoped>
.search {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 24px;
}

.search .field {
  max-width: 420px;
}

.search p {
  margin: 0;
  color: var(--muted);
  font-size: 14.5px;
  white-space: nowrap;
}
</style>
