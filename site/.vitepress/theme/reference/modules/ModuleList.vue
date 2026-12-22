<script setup lang="ts">
import { data } from './modules.data'
import InlineText from '../api/InlineText.vue'

const props = defineProps<{ for: 'server' | 'plugins' }>()

// Modules nobody can turn off are there for plugins to build on.
const modules = data.filter((x) => (x.state === 'always') === (props.for === 'plugins')).sort((a, b) => Number(b.state === 'on') - Number(a.state === 'on'))
</script>

<template>
  <ul class="module-list">
    <li v-for="module in modules" :key="module.slug">
      <a class="plain" :href="`/modules/${module.slug}`">
        <strong>{{ module.title }}</strong>
        <span v-if="module.state !== 'off'" class="tag good">{{ module.state === 'on' ? 'On' : 'Always on' }}</span>
        <span v-if="module.marksModded" class="tag warn">Marks server as modded</span>
        <span v-if="!module.inMinimal" class="tag">Not in Minimal</span>
        <span v-if="!module.worksOnVanilla" class="tag">No effect in Vanilla</span>
        <span v-if="module.summary" class="summary"><InlineText :text="module.summary" /></span>
      </a>
    </li>
  </ul>
</template>

<style scoped>
.module-list {
  padding: 0;
  list-style: none;
}

.module-list li {
  margin: 0;
  border-top: 1px solid var(--line);
}

.module-list a {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  padding: 14px 0;
}

strong {
  margin-right: 4px;
  font-size: 17px;
}

a:hover strong {
  color: var(--ember);
}

.summary {
  flex-basis: 100%;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.5;
}
</style>
