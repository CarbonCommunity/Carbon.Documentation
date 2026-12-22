<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { searchEntities, type EntitySummary } from '../../server/calls'
import { plural } from '../format'
import { usePanel } from '../panel'
import { messageOf } from '../toasts'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'
import EntityPanel from './EntityPanel.vue'

/** The most the server gives at once. */
const MAX = 200
const EXAMPLES = ['cupboard', 'AutoTurret', 'minicopter', 'player']
const RANGE = /^\s*(-?[\d.]+)[ ,]+(-?[\d.]+)[ ,]+(-?[\d.]+)\s*:\s*([\d.]+)\s*(?::\s*(.*))?$/

const { session, detail, pick } = usePanel()
const search = ref('')
const found = shallowRef<(EntitySummary & { id: string })[] | null>(null)
const isSearching = ref(false)
const problem = ref('')

async function run(text = search.value) {
  search.value = text
  problem.value = ''
  const range = RANGE.exec(text)
  if (text.includes(':') && !range) {
    problem.value = 'To look around a place, write its coordinates, a colon and the distance in metres: 120 10 -340:50'
    return
  }
  isSearching.value = true
  try {
    // Some Carbon versions turn the third part around and leave out what matches, so it is applied here.
    const entities = await searchEntities(session.link, MAX, range ? `${range[1]} ${range[2]} ${range[3]}:${range[4]}` : text.trim())
    const needle = range?.[5]?.trim().toLowerCase()
    found.value = entities.filter((x) => !needle || x.name.toLowerCase().includes(needle) || x.netId.includes(needle)).map((x) => ({ ...x, id: x.netId }))
  } catch (error) {
    problem.value = messageOf(error)
  }
  isSearching.value = false
}

const placeOf = (entity: EntitySummary) => entity.position.map((x) => Math.round(x) + 0).join(' ')
</script>

<template>
  <div class="section">
    <form class="toolbar" @submit.prevent="run()">
      <input v-model="search" type="search" class="field" placeholder="Prefab, type or net ID" aria-label="Find entities by prefab, type or net ID" autocapitalize="off" spellcheck="false" />
      <button type="submit" class="button small" :disabled="isSearching || !search.trim()">{{ isSearching ? 'Looking' : 'Find' }}</button>
      <span v-if="found" class="small-text" role="status">{{ found.length >= MAX ? `First ${MAX}. Be more exact to see others.` : plural(found.length, 'entity', 'entities') }}</span>
    </form>

    <Notice v-if="problem" title="That didn’t work" :text="problem" />
    <Notice v-else-if="!found" title="Find anything on the map" text="By part of its prefab name, its type in the code or its net ID. To look around a place, write coordinates and a distance: 120 10 -340:50">
      <button v-for="example in EXAMPLES" :key="example" type="button" class="button small" @click="run(example)">{{ example }}</button>
    </Notice>
    <Notice v-else-if="found.length === 0" title="Nothing matches" :text="`No entity on the server fits “${search.trim()}”.`" />
    <VirtualList v-else :items="found" :row-height="54" label="Entities">
      <template #default="{ item }">
        <button type="button" class="row-button entity" :aria-pressed="item.netId === detail" @click="pick(item.netId === detail ? '' : item.netId)">
          <span class="name"
            ><b class="ellipsis">{{ item.shortName }}</b
            ><small class="ellipsis">{{ item.name }}</small></span
          >
          <span class="numbers muted place">{{ placeOf(item) }}</span>
          <span class="numbers muted id">{{ item.netId }}</span>
        </button>
      </template>
    </VirtualList>

    <EntityPanel v-if="detail" :key="detail" :net-id="detail" @close="pick('')" @killed="found = found?.filter((x) => x.netId !== detail) ?? null" />
  </div>
</template>

<style scoped>
.entity {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 130px 90px;
  align-items: center;
  gap: 16px;
}

.name {
  min-width: 0;
}

b,
small {
  display: block;
}

b {
  font-weight: 560;
}

small {
  color: var(--faint);
  font-size: 13px;
}

.place,
.id {
  font-size: 13.5px;
  text-align: right;
}

@media (max-width: 700px) {
  .entity {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .id {
    display: none;
  }
}
</style>
