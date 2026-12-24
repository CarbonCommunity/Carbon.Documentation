<script setup lang="ts">
import { Backpack, Shirt } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import type { AssetClient } from '../../rust-files/client'
import type { Garment, GarmentPlace } from '../../rust-files/figure'
import ItemPicture from '../ui/ItemPicture.vue'
import { outfit, SLOTS, toggleGarment } from './outfit'
import type { PlayerState } from './render/player'

/** Without a client the game's files aren't open. */
const props = defineProps<{ client: AssetClient | null; state: PlayerState }>()

const PLACES: { id: GarmentPlace; name: string }[] = [
  { id: 'head', name: 'Head' },
  { id: 'body', name: 'Chest' },
  { id: 'hands', name: 'Hands' },
  { id: 'legs', name: 'Legs' },
  { id: 'feet', name: 'Feet' },
  { id: 'suit', name: 'Whole body' },
  { id: 'back', name: 'Back' },
]

const garments = ref<Map<string, Garment>>(new Map())
const problem = ref('')
const note = ref('')
const search = ref('')

watch(
  () => props.client,
  async (client) => {
    garments.value = new Map()
    problem.value = ''
    if (!client) return
    try {
      const all = await client.wardrobe()
      if (client === props.client) garments.value = new Map(all.map((x) => [x.shortName, x]))
    } catch {
      if (client === props.client) problem.value = 'The clothes couldn’t be read from Rust’s files.'
    }
  },
  { immediate: true }
)

const nameOf = (shortName: string) => garments.value.get(shortName)?.name ?? shortName
const isPack = (shortName: string) => !!garments.value.get(shortName)?.isBackpack
const slots = computed(() => {
  const worn = outfit.worn.filter((x) => !isPack(x))
  return [...Array.from({ length: SLOTS }, (_, i) => ({ item: worn[i] ?? '', icon: Shirt, name: 'Empty' })), { item: outfit.worn.find(isPack) ?? '', icon: Backpack, name: 'Nothing on the back' }]
})
const groups = computed(() => {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean)
  const found = [...garments.value.values()].filter((x) => words.every((word) => x.name.toLowerCase().includes(word) || x.shortName.includes(word)))
  return PLACES.map((x) => ({ ...x, items: found.filter((y) => y.place === x.id) })).filter((x) => x.items.length)
})

function toggle(garment: Garment) {
  note.value = toggleGarment(garment, garments.value) ? '' : 'All seven slots are taken. Take something off first.'
}

function takeOff(shortName: string) {
  note.value = ''
  outfit.worn = outfit.worn.filter((x) => x !== shortName)
}
</script>

<template>
  <section class="clothing" aria-label="Player">
    <div class="top">
      <div class="worn" role="group" aria-label="What they wear">
        <button v-for="({ item, icon, name }, i) in slots" :key="i" type="button" class="slot" :disabled="!item" :title="item ? `${nameOf(item)}\nClick to take it off` : name" :aria-label="item ? `Take off ${nameOf(item)}` : name" @click="takeOff(item)">
          <ItemPicture v-if="item" :key="item" :short-name="item" />
          <component :is="icon" v-else class="empty" />
        </button>
      </div>
      <div class="row">
        <label class="stay"><input v-model="outfit.isKept" type="checkbox" /> Stay on the map after walking</label>
        <button type="button" class="all" :disabled="!outfit.worn.length" @click="outfit.worn = []">Take all off</button>
      </div>
      <p v-if="!client">Open Rust’s folder to see the player and their clothes on the map.</p>
      <template v-else>
        <p v-if="problem || state === 'failed'" class="problem" role="alert">{{ problem || 'The player couldn’t be read from Rust’s files.' }}</p>
        <p v-else-if="note" class="problem" role="status">{{ note }}</p>
        <p v-else role="status">{{ state === 'loading' ? 'Getting dressed' : state === 'ready' ? 'Look down while you walk to see it on you.' : 'You see it on you when you walk.' }}</p>
        <input v-model="search" type="search" class="search" placeholder="Find clothes" aria-label="Find clothes" spellcheck="false" />
      </template>
    </div>
    <div v-if="client" class="list">
      <p v-if="!garments.size && !problem">Reading the clothes</p>
      <p v-else-if="!groups.length && !problem">Nothing is called that.</p>
      <div v-for="{ id, name, items } in groups" :key="id">
        <h3>{{ name }}</h3>
        <div class="grid">
          <button v-for="x in items" :key="x.shortName" type="button" class="slot" :aria-pressed="outfit.worn.includes(x.shortName)" :title="`${x.name}\n${x.shortName}`" :aria-label="x.name" @click="toggle(x)"><ItemPicture :short-name="x.shortName" /></button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.clothing {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  font-size: 13.5px;
}

.top {
  display: grid;
  flex: none;
  gap: 10px;
  padding: 12px;
  border-bottom: 1px solid var(--line);
}

.worn,
.grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 3px;
}

.grid {
  grid-template-columns: repeat(auto-fill, minmax(46px, 1fr));
}

.slot {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 2px;
  background: rgb(236 232 226 / 0.075);
  color: var(--text);
  cursor: pointer;
}

.slot:disabled {
  opacity: 1;
  cursor: default;
}

.slot:not(:disabled):hover {
  background: rgb(236 232 226 / 0.16);
}

.slot[aria-pressed='true'] {
  background: #1f6596;
}

.empty {
  width: 40%;
  height: 40%;
  opacity: 0.16;
  stroke-width: 1.4;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: center;
  justify-content: space-between;
}

.stay {
  display: flex;
  gap: 8px;
  align-items: center;
  cursor: pointer;
}

.stay input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--ember);
}

.all {
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.all:hover:not(:disabled) {
  color: var(--text);
}

.all:disabled {
  opacity: 0.4;
  cursor: default;
}

p {
  margin: 0;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.4;
}

.problem {
  color: var(--warn);
}

.search {
  width: 100%;
  min-height: 30px;
  padding: 4px 9px;
  border: 1px solid var(--line);
  border-radius: 3px;
  background: var(--bg-sunken);
  color: var(--text);
  font: inherit;
}

.list {
  display: grid;
  gap: 14px;
  align-content: start;
  min-height: 0;
  padding: 12px;
  overflow-y: auto;
  scrollbar-width: thin;
}

h3 {
  margin: 0 0 6px;
  font-size: 13px;
}
</style>
