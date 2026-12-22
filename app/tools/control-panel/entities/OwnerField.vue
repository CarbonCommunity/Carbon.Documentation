<script setup lang="ts">
import { UserRound, X } from '@lucide/vue'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { usePanel } from '../panel'

/** Who something belongs to: found by name among the players on the map, or by Steam ID. "0" is no one. */
const value = defineModel<string>({ required: true })
const { session, can } = usePanel()

const SHOWN = 6
const isOpen = ref(false)
const search = ref('')
const at = ref(0)

const people = computed(() => [...(session.data.players?.online ?? []), ...(session.data.players?.sleeping ?? [])])
const nameOf = (steamId: string) => people.value.find((x) => x.steamId === steamId)?.name ?? ''
const text = computed(() => (value.value === '0' ? 'No one' : nameOf(value.value) || value.value))

const found = computed(() => {
  const needle = search.value.trim().toLowerCase()
  const list = people.value.filter((x) => x.name.toLowerCase().includes(needle) || x.steamId.startsWith(needle)).map(({ steamId, name }) => ({ steamId, name }))
  if (/^\d{17}$/.test(needle) && !list.length) list.push({ steamId: needle, name: 'This Steam ID' })
  return list.slice(0, SHOWN)
})

/** Opens downwards, where the edge of the panel or its save bar can be in the way. */
const list = useTemplateRef('list')
watch([isOpen, () => found.value.length], () => list.value?.scrollIntoView({ block: 'nearest' }), { flush: 'post' })

onMounted(() => {
  if (can('players_view') && !session.data.players) void session.refreshPlayers().catch(() => {})
})

function open() {
  search.value = ''
  at.value = 0
  isOpen.value = true
}
function choose(steamId: string) {
  value.value = steamId
  isOpen.value = false
}
function move(by: number) {
  if (found.value.length) at.value = (at.value + by + found.value.length) % found.value.length
}
</script>

<template>
  <div class="owner">
    <div class="line">
      <UserRound :size="15" />
      <input
        class="field"
        role="combobox"
        aria-label="Owner"
        aria-autocomplete="list"
        aria-controls="owner-options"
        :aria-expanded="isOpen"
        :aria-activedescendant="isOpen && found.length ? `owner-${at}` : undefined"
        autocomplete="off"
        spellcheck="false"
        :placeholder="isOpen ? 'Name or Steam ID' : ''"
        :value="isOpen ? search : text"
        @focus="open"
        @blur="isOpen = false"
        @input="(search = ($event.target as HTMLInputElement).value), (at = 0), (isOpen = true)"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="isOpen && found[at] && choose(found[at].steamId)"
        @keydown.esc="isOpen && ($event.stopPropagation(), (isOpen = false))"
      />
      <button v-if="value !== '0'" type="button" class="none" aria-label="No owner" title="No owner" @click="choose('0')"><X :size="15" /></button>
    </div>
    <ul v-if="isOpen" ref="list" id="owner-options" role="listbox" aria-label="Players">
      <!-- Pressing one must not take the focus first, that closes the list. -->
      <li v-for="(person, i) in found" :id="`owner-${i}`" :key="person.steamId" role="option" :aria-selected="i === at" @pointerenter="at = i" @pointerdown.prevent @click="choose(person.steamId)">
        <b class="ellipsis">{{ person.name || person.steamId }}</b
        ><small class="numbers">{{ person.steamId }}</small>
      </li>
      <li v-if="!found.length" class="nobody">No player on the map fits. A whole Steam ID works too.</li>
    </ul>
  </div>
</template>

<style scoped>
.line {
  position: relative;
}

.line > svg {
  position: absolute;
  top: 10px;
  left: 10px;
  color: var(--muted);
  pointer-events: none;
}

.line .field {
  width: 100%;
  padding-inline: 32px;
}

.none {
  position: absolute;
  top: 0;
  right: 0;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--muted);
}

.none:hover {
  color: var(--text);
}

ul {
  scroll-margin-bottom: 170px;
  margin: 4px 0 0;
  padding: 4px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--raised);
  list-style: none;
}

li {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 6px 8px;
  border-radius: var(--radius);
  font-size: 13.5px;
  cursor: pointer;
}

li[aria-selected='true'] {
  background: var(--line-strong);
}

li b {
  flex: 1;
  font-weight: 560;
}

small,
.nobody {
  color: var(--muted);
}

.nobody {
  cursor: default;
}
</style>
