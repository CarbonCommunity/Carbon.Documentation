<script setup lang="ts">
import { computed } from 'vue'
import { tokenize } from './syntax'

/** C# with type names linked to their pages. `name` is what the signature declares. */
const props = defineProps<{ code: string; links?: Record<string, string>; name?: string }>()

const tokens = computed(() => {
  const all = tokenize(props.code)
  const declared = all.findLastIndex((token, index) => token.text === props.name && /^\s*($|[({<=\s])/.test(all.slice(index + 1).map((x) => x.text).join('').slice(0, 2)) && !all.slice(0, index).some((x) => x.text === '(' || x.text === '{'))
  return all.map((token, index) => ({ ...token, kind: index === declared ? ('name' as const) : token.kind, slug: index === declared ? undefined : props.links?.[token.text] }))
})
</script>

<template>
  <code class="signature"
    ><template v-for="(token, index) in tokens" :key="index"
      ><a v-if="token.slug" :href="`/api/${token.slug}`" class="plain type">{{ token.text }}</a
      ><span v-else-if="token.kind" :class="token.kind">{{ token.text }}</span
      ><template v-else>{{ token.text }}</template></template
    ></code
  >
</template>

<style scoped>
.signature {
  padding: 0;
  background: none;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.keyword {
  color: var(--faint);
}

.type {
  color: var(--edition-vanilla);
}

.string {
  color: var(--good);
}

.number {
  color: var(--info);
}

.comment {
  color: var(--faint);
}

.name {
  color: var(--text);
  font-weight: 650;
}

a.type {
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
}

a.type:hover {
  color: var(--ember);
  text-decoration-color: currentcolor;
}
</style>
