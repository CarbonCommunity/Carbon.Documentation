<script setup lang="ts">
import CopyButton from '../../content/CopyButton.vue'
import { data as switches } from './switches.data'

const anchor = (name: string) => name.replace(/^[+-]/, '')
</script>

<template>
  <dl class="switches">
    <div v-for="x in switches" :id="anchor(x.name)" :key="x.name">
      <dt>
        <a class="plain" :href="`#${anchor(x.name)}`" :aria-label="`Link to ${x.name}`"
          ><code>{{ x.name }}</code></a
        >
        <CopyButton :text="x.name" />
      </dt>
      <dd>{{ x.help }} <span v-if="!x.inVanilla" class="tag">Not in Vanilla</span></dd>
    </div>
  </dl>
</template>

<style scoped>
.switches {
  margin-top: 24px;
  border-top: 1px solid var(--line-strong);
}

.switches > div {
  display: grid;
  grid-template-columns: minmax(240px, 0.42fr) minmax(0, 1fr);
  gap: 4px 24px;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
  scroll-margin-top: calc(var(--bar) + 16px);
}

.switches > div:target {
  padding-left: 12px;
  background: var(--ember-tint);
  box-shadow: inset 2px 0 var(--ember);
}

dt {
  display: flex;
  gap: 4px;
  align-items: center;
}

dt code {
  padding: 0;
  background: none;
  font-size: 13.5px;
  font-weight: 560;
}

dt a:hover {
  color: var(--ember);
}

dd {
  margin: 0;
  padding: 4px 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.6;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

@media (max-width: 720px) {
  .switches > div {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
