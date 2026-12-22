<script setup lang="ts">
import type { Person } from '../../server/calls'
import { usePanel } from '../panel'

/** Someone in a team or a clan, with a dot for where they are. The slots are for what else is known. */
defineProps<{ person: Person; tag?: string }>()
defineSlots<{ default?(): unknown }>()
const { open } = usePanel()

const WHERE = { online: 'Online', sleeping: 'Sleeping', away: 'Not on the map' }
</script>

<template>
  <li>
    <i :class="person.presence" :title="WHERE[person.presence]" />
    <div>
      <p class="top">
        <button v-if="person.presence !== 'away'" type="button" class="name ellipsis" title="Open this player" @click="open('players', person.steamId)">{{ person.name || person.steamId }}</button>
        <b v-else class="name ellipsis">{{ person.name || person.steamId }}</b>
        <span v-if="tag" class="tag">{{ tag }}</span>
        <a class="link steam" :href="`https://steamcommunity.com/profiles/${person.steamId}`" target="_blank" rel="noopener">Steam</a>
      </p>
      <p class="small-text">{{ WHERE[person.presence] }}<slot /></p>
    </div>
  </li>
</template>

<style scoped>
li {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr);
  gap: 10px;
}

i {
  width: 8px;
  height: 8px;
  margin-top: 8px;
  border-radius: 50%;
  background: var(--line-strong);
}

i.online {
  background: var(--good);
}

i.sleeping {
  background: var(--warn);
}

.top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.name {
  font-weight: 560;
  text-align: left;
}

button.name:hover {
  text-decoration: underline;
}

.tag {
  flex: none;
}

.steam {
  margin-left: auto;
  font-size: 13.5px;
}

.small-text {
  overflow-wrap: anywhere;
}
</style>
