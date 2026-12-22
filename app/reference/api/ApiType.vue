<script setup lang="ts">
import { useData } from '../../lib/page'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import CodeSample from './CodeSample.vue'
import { GROUPS } from './groups'
import InlineText from './InlineText.vue'
import MemberItem from './MemberItem.vue'
import Signature from './Signature.vue'
import type { Member, TypeDetails, TypeKind } from './types'

const { params } = useData()
const type = computed(() => params.value as unknown as TypeDetails)

const KINDS: Record<TypeKind, string> = { class: 'Class', struct: 'Struct', interface: 'Interface', enum: 'Enum', record: 'Record', attribute: 'Attribute' }

const SECTIONS: { id: string; title: string; kinds: Member['kind'][] }[] = [
  { id: 'all-values', title: 'Values', kinds: ['value'] },
  { id: 'all-constructors', title: 'Create one', kinds: ['constructor'] },
  { id: 'all-properties', title: 'Properties and fields', kinds: ['property', 'field'] },
  { id: 'all-methods', title: 'Methods', kinds: ['method'] },
  { id: 'all-events', title: 'Events', kinds: ['event', 'delegate'] },
  { id: 'all-operators', title: 'Operators', kinds: ['operator'] },
]

const FILTER_FROM = 16
const query = ref('')

const sections = computed(() => {
  const text = query.value.trim().toLowerCase()
  const members = text ? type.value.members.filter((x) => x.name.toLowerCase().includes(text) || x.summary?.toLowerCase().includes(text)) : type.value.members
  return SECTIONS.map((section) => {
    const own = members.filter((x) => section.kinds.includes(x.kind))
    // Overloads belong together, wherever they are in the file.
    const names = [...new Set(own.map((x) => x.name))]
    return { ...section, members: names.flatMap((name) => own.filter((x) => x.name === name)) }
  }).filter((x) => x.members.length > 0)
})

// `:target` doesn't follow links that open without loading the page.
const linked = ref('')
const readHash = () => (linked.value = decodeURIComponent(location.hash.slice(1)))
onMounted(() => {
  readHash()
  addEventListener('hashchange', readHash)
})
onBeforeUnmount(() => removeEventListener('hashchange', readHash))
watch(type, readHash, { flush: 'post' })

const group = computed(() => GROUPS.find((x) => x.id === type.value.group)!)
const outer = computed(() => type.value.name.split('.').slice(0, -1).join('.'))
const using = computed(() => type.value.namespace && `using ${type.value.namespace};`)
</script>

<template>
  <div class="api-type">
    <p class="trail">
      <a class="plain" href="/api/">API</a> <span aria-hidden="true">/</span> <a class="plain" :href="`/api/#${group.id}`">{{ group.title }}</a>
    </p>

    <header>
      <h1>
        <span v-if="outer" class="outer">{{ outer }}.</span><wbr />{{ type.name.slice(outer ? outer.length + 1 : 0) }}
      </h1>
      <span class="tag">{{ KINDS[type.kind] }}</span>
      <span v-if="type.missingFrom === 'vanilla'" class="tag warn">Not in Carbon Vanilla</span>
      <span v-if="type.missingFrom === 'minimal'" class="tag warn">Not in Carbon Minimal</span>
      <span v-if="type.obsolete" class="tag warn">Obsolete</span>
    </header>

    <p v-if="type.obsolete" class="lead"><InlineText :text="type.obsolete" /></p>
    <p v-if="type.summary" class="lead"><InlineText :text="type.summary" :links="type.links" /></p>
    <p v-if="type.remarks" class="remarks"><InlineText :text="type.remarks" :links="type.links" /></p>

    <div class="declaration">
      <Signature :code="type.declaration" :links="type.links" :name="type.name.split('.').at(-1)!.replace(/<.*/, '')" />
      <a class="plain" :href="`${type.repository}${type.file}#L${type.line}`" target="_blank" rel="noopener">Source on GitHub</a>
    </div>
    <p v-if="using" class="using">
      <span>Needs</span> <code>{{ using }}</code> <CopyButton :text="using" />
    </p>

    <section v-if="type.usage || type.example">
      <h2 id="how-to-use-it">How to use it</h2>
      <CodeSample v-if="type.example ?? type.usage?.code" :code="(type.example ?? type.usage?.code)!" :links="type.links" />
      <p v-if="type.usage?.guide">
        Read more in <a :href="type.usage.guide.link">{{ type.usage.guide.text }}</a
        >.
      </p>
    </section>

    <section v-if="type.sources.length">
      <h2 id="where-you-get-one">Where you get one</h2>
      <p class="names">
        <a v-for="source in type.sources" :key="source.link" :href="source.link" class="plain">{{ source.text }}</a>
      </p>
    </section>

    <label v-if="type.members.length >= FILTER_FROM" class="filter">
      <span class="sr-only">Filter members</span>
      <input v-model="query" class="field" type="search" :placeholder="`Filter ${type.members.length} members`" autocomplete="off" spellcheck="false" />
    </label>
    <p v-if="query && !sections.length" class="none">Nothing here is called “{{ query }}”. It may be inherited, see below.</p>

    <section v-for="section in sections" :key="section.id">
      <h2 :id="section.id">
        {{ section.title }} <span class="count">{{ section.members.length }}</span>
      </h2>
      <div class="members">
        <MemberItem v-for="member in section.members" :key="member.id" :class="{ linked: member.id === linked }" :member="member" :links="type.links" :repository="type.repository" :file="type.file" />
      </div>
    </section>

    <section v-if="type.nested.length">
      <h2 id="types-inside">Types inside</h2>
      <p class="names">
        <a v-for="nested in type.nested" :key="nested.link" :href="nested.link" class="plain">{{ nested.text }}</a>
      </p>
    </section>

    <section v-if="type.inherited.length">
      <h2 id="inherited">Inherited</h2>
      <details v-for="(base, index) in type.inherited" :key="base.slug" :open="index === 0">
        <summary>
          From {{ base.name }} <span class="count">{{ base.members.length }}</span>
        </summary>
        <p class="names">
          <a v-for="member in base.members" :key="member.link" :href="member.link" class="plain">{{ member.text }}</a>
        </p>
      </details>
    </section>

    <section v-if="type.derived.length">
      <h2 id="built-on-it">{{ type.kind === 'interface' ? 'Types that implement it' : 'Types built on it' }}</h2>
      <p class="names">
        <a v-for="child in type.derived" :key="child.link" :href="child.link" class="plain">{{ child.text }}</a>
      </p>
    </section>
  </div>
</template>

<style scoped>
.trail {
  margin: 0 0 14px;
  color: var(--faint);
  font-size: 14px;
}

.trail a:hover {
  color: var(--ember);
}

header {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 10px;
  align-items: center;
}

h1 {
  margin-right: 6px;
  font-size: clamp(26px, 4vw, 36px);
  overflow-wrap: anywhere;
}

.outer {
  color: var(--faint);
  font-weight: 500;
}

.lead {
  max-width: var(--measure);
  margin-top: 14px;
  color: var(--muted);
  font-size: 18px;
  line-height: 1.55;
}

.remarks {
  max-width: var(--measure);
}

.declaration {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 28px;
  padding: 14px 18px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.declaration a:last-child {
  color: var(--muted);
  font-size: 14px;
}

.declaration a:last-child:hover {
  color: var(--ember);
}

.using {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 8px;
  color: var(--faint);
  font-size: 14.5px;
}

.count {
  margin-left: 4px;
  color: var(--faint);
  font-size: 0.72em;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.filter {
  display: block;
  max-width: 26rem;
  margin-top: 48px;
}

.none {
  color: var(--muted);
}

.members {
  margin-top: 16px;
}

.names {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  font-family: var(--mono);
  font-size: 13.5px;
}

.names a {
  color: var(--muted);
  min-width: 0;
  overflow-wrap: anywhere;
}

.names a:hover {
  color: var(--ember);
}

details {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

summary {
  font-weight: 600;
  cursor: pointer;
}
</style>
