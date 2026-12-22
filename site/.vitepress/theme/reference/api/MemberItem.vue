<script setup lang="ts">
import InlineText from './InlineText.vue'
import Signature from './Signature.vue'
import CodeSample from './CodeSample.vue'
import type { Member } from './types'

defineProps<{
  member: Member & { id?: string }
  links: Record<string, string>
  /** Start of the source links, and the file for members that don't name one. */
  repository: string
  file: string
}>()
</script>

<template>
  <div :id="member.id" class="member">
    <div class="head">
      <Signature :code="member.signature" :links="links" :name="member.name" />
      <a v-if="member.line" class="plain source" :href="`${repository}${member.file ?? file}#L${member.line}`" target="_blank" rel="noopener" :aria-label="`Source of ${member.name}`">Source</a>
    </div>
    <p v-if="member.obsolete" class="obsolete"><span class="tag warn">Obsolete</span> <InlineText :text="member.obsolete" /></p>
    <p v-if="member.summary"><InlineText :text="member.summary" :links="links" /></p>
    <p v-if="member.remarks"><InlineText :text="member.remarks" :links="links" /></p>
    <ul v-if="member.params">
      <li v-for="param in member.params" :key="param.name">
        <code>{{ param.name }}</code> <InlineText :text="param.summary" :links="links" />
      </li>
    </ul>
    <p v-if="member.returns">Returns <InlineText :text="member.returns" :links="links" /></p>
    <CodeSample v-if="member.example" :code="member.example" :links="links" />
  </div>
</template>

<style scoped>
.member {
  padding: 12px 0;
  border-top: 1px solid var(--line);
  scroll-margin-top: 12px;
}

.member.linked {
  background: var(--ember-tint);
  margin-inline: -12px;
  padding-inline: 12px;
  box-shadow: inset 2px 0 var(--ember);
}

.head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 20px;
  align-items: baseline;
}

.head > :deep(.signature) {
  padding-left: 2ch;
  text-indent: -2ch;
}

.source {
  color: var(--faint);
  font-size: 13px;
}

.source:hover {
  color: var(--ember);
}

.member p,
.member ul {
  max-width: var(--measure);
  margin-top: 6px;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.6;
}

.member ul {
  padding-left: 18px;
}
</style>
