<script setup lang="ts">
import { Check, CircleAlert, Info, TriangleAlert } from '@lucide/vue'
import { usePanel } from '../../panel'
import type { Matter } from './attention'

defineProps<{ matters: Matter[]; checked: string[] }>()
const { open } = usePanel()

const ICONS = { bad: CircleAlert, warn: TriangleAlert, info: Info }
</script>

<template>
  <section class="card" aria-labelledby="attention">
    <header>
      <h3 id="attention">Needs a look</h3>
      <span v-if="matters.length" class="count numbers">{{ matters.length }}</span>
    </header>
    <ul v-if="matters.length" class="list">
      <li v-for="x in matters" :key="x.id" :class="x.level">
        <component :is="ICONS[x.level]" :size="15" />
        <div>
          <p class="title">{{ x.title }}</p>
          <p v-if="x.text" class="small-text text" :title="x.text">{{ x.text }}</p>
        </div>
        <button v-if="x.to" type="button" class="button small" @click="open(x.to.section, x.to.detail)">{{ x.to.label }}</button>
      </li>
    </ul>
    <div v-else class="list fine">
      <p class="title">Nothing right now</p>
      <p v-for="text in checked" :key="text" class="small-text"><Check :size="14" />{{ text }}</p>
    </div>
  </section>
</template>

<style scoped>
.count {
  color: var(--warn);
}

li {
  display: grid;
  grid-template-columns: 15px minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px;
  padding: 7px 12px;
}

li + li {
  border-top: 1px solid var(--line);
}

li > svg {
  margin-top: 2px;
  color: var(--info);
}

.bad > svg {
  color: var(--bad);
}

.warn > svg {
  color: var(--warn);
}

.title {
  font-weight: 560;
  overflow-wrap: anywhere;
}

.text {
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.fine {
  padding: 2px 12px 12px;
}

.fine .small-text {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
}

.fine svg {
  flex: none;
  color: var(--good);
}
</style>
