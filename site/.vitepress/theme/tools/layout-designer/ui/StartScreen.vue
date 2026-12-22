<script setup lang="ts">
import { Ellipsis, FileUp } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { Example, Layout } from '../model/layout'
import { buildStarter, STARTERS } from '../model/starters'
import { notify } from '../state/dialogs'
import { loadExamples, openAllExamples, openExample } from '../state/files'
import { layouts, newLayout, switchLayout } from '../state/layouts'
import { layoutItems } from './layoutActions'
import MenuButton from './MenuButton.vue'
import StaticPreview from './StaticPreview.vue'

defineEmits<{ import: [] }>()

const starters = STARTERS.map((x) => ({ ...x, data: buildStarter(x.id) }))

const SHOWN = 8
const isAll = ref(false)
const mine = computed(() => layouts.value.filter((x) => x.folder !== 'Examples').sort((a, b) => b.updatedAt - a.updatedAt))
const shown = computed(() => (isAll.value ? mine.value : mine.value.slice(0, SHOWN)))
const examples = shallowRef<Example[]>([])
const examplesFailed = ref(false)

const GROUPS: { category: Example['category']; title: string }[] = [
  { category: 'showcase', title: 'Whole interfaces' },
  { category: 'element', title: 'Elements' },
  { category: 'fill', title: 'Images' },
  { category: 'modifier', title: 'Outlines, borders and dragging' },
]

const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })
const edited = ({ updatedAt }: Layout) => (updatedAt ? when.format(updatedAt) : '')

async function readExamples() {
  examplesFailed.value = false
  try {
    examples.value = await loadExamples()
  } catch {
    examplesFailed.value = true
  }
}
onMounted(readExamples)

async function openAll() {
  notify(`${await openAllExamples()} examples are in the folder “Examples” now.`)
}
</script>

<template>
  <div class="start">
    <div class="inner">
      <header>
        <div>
          <h1>Layout Designer</h1>
          <p>Draw an interface for Rust and take the C# for it into your plugin.</p>
        </div>
        <button type="button" class="button" @click="$emit('import')"><FileUp :size="16" />Import</button>
      </header>

      <section v-if="mine.length" aria-labelledby="mine">
        <h2 id="mine">Go on with</h2>
        <ul class="grid small">
          <li v-for="layout in shown" :key="layout.id">
            <button type="button" class="tile" @click="switchLayout(layout.id)">
              <StaticPreview :data="layout.data" :label="`Preview of ${layout.name}`" crop /><strong>{{ layout.name }}</strong><small>{{ edited(layout) }}</small>
            </button>
            <MenuButton class="more" :label="`Actions for ${layout.name}`" :icon="Ellipsis" icon-only end :items="layoutItems(layout)" />
          </li>
        </ul>
        <button v-if="mine.length > SHOWN && !isAll" type="button" class="button small" @click="isAll = true">Show all {{ mine.length }}</button>
      </section>

      <section aria-labelledby="new">
        <h2 id="new">{{ mine.length ? 'Start something new' : 'What do you want to make?' }}</h2>
        <ul class="grid">
          <li v-for="starter in starters" :key="starter.id">
            <button type="button" class="tile" @click="newLayout(starter.id)">
              <StaticPreview :data="starter.data" :label="`Preview: ${starter.name}`" crop /><strong>{{ starter.name }}</strong><small>{{ starter.hint }}</small>
            </button>
          </li>
        </ul>
      </section>

      <section aria-labelledby="examples">
        <h2 id="examples">Look at an example</h2>
        <p>Each one shows a single thing you can take over. The pictures are from the game.</p>
        <p v-if="examplesFailed">The examples didn’t load. <button type="button" class="link" @click="readExamples">Try again</button></p>
        <template v-for="group in GROUPS" :key="group.category">
          <h3 v-if="examples.length">{{ group.title }}</h3>
          <ul class="grid small">
            <li v-for="example in examples.filter((x) => x.category === group.category)" :key="example.id">
              <button type="button" class="tile" @click="openExample(example)">
                <img v-if="example.id !== 'all-examples'" :src="`/layout-designer/examples/${example.id}.png`" alt="" loading="lazy" />
                <StaticPreview v-else :data="example.data" label="" crop />
                <strong>{{ example.name }}</strong><small>{{ example.hint }}</small>
              </button>
            </li>
          </ul>
        </template>
        <button v-if="examples.length" type="button" class="button small" @click="openAll">Add all of them to my layouts</button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.start {
  height: 100%;
  overflow-y: auto;
}

.inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 52px;
  max-width: 1180px;
  margin: 0 auto;
  padding: 44px 24px 80px;
}

header {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 24px;
}

header .button {
  flex: none;
}

h1 {
  font-size: 32px;
  font-stretch: 115%;
}

h2 {
  font-size: 20px;
}

h3 {
  margin-top: 26px;
  color: var(--muted);
  font-size: 15px;
}

p {
  margin-top: 8px;
  color: var(--muted);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr));
  gap: 26px 20px;
  margin: 18px 0 20px;
  padding: 0;
  list-style: none;
}

.grid.small {
  grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
}

li {
  position: relative;
}

.tile {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  width: 100%;
  height: 100%;
  text-align: left;
}

.tile :is(.preview, img) {
  width: 100%;
  margin-bottom: 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  transition: border-color 0.15s;
}

img {
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.tile:hover :is(.preview, img) {
  border-color: var(--ember);
}

strong {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
}

small {
  color: var(--muted);
  font-size: 14px;
  line-height: 1.45;
}

li :deep(.more) {
  position: absolute;
  top: 7px;
  right: 7px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
}

.link {
  color: var(--text);
  text-decoration: underline;
}
</style>
