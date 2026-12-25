<script setup lang="ts">
import { computed, ref } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import type { Player } from '../../server/calls'
import { duration, number, plural } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf } from '../toasts'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'
import PlayerWindow from './PlayerWindow.vue'

const { session, detail, pick, entry } = usePanel()
const search = ref('')
const isSleeping = ref(false)
const sort = useSort<Player, 'name' | 'ping' | 'time' | 'health'>(
  {
    name: { label: 'Player', value: (x) => x.name },
    ping: { label: 'Ping', value: (x) => (x.ping < 0 ? null : x.ping), isDown: true },
    time: { label: 'Here for', value: (x) => (x.ping < 0 ? null : x.connectedSeconds), isDown: true },
    health: { label: 'Health', value: (x) => x.health },
  },
  'time'
)
const problem = ref('')

usePoll(async () => {
  try {
    await session.refreshPlayers()
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}, 5000)

const players = computed(() => session.data.players)
const everyone = computed(() => [...(players.value?.online ?? []), ...(players.value?.sleeping ?? [])])
const picked = computed(() => everyone.value.find((x) => x.steamId === detail.value) ?? null)

const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  // Someone looked for by name is wanted wherever they are.
  const from = needle ? everyone.value : isSleeping.value ? (players.value?.sleeping ?? []) : (players.value?.online ?? [])
  return sort.apply(from.filter((x) => !needle || x.name.toLowerCase().includes(needle) || x.steamId.includes(needle))).map((player) => ({ id: player.steamId, player }))
})
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <div class="segments" role="group" aria-label="Which players to show">
        <button type="button" :aria-pressed="!isSleeping" @click="isSleeping = false">Online <span class="numbers">{{ number(players?.online.length ?? 0) }}</span></button>
        <button v-if="entry.saved.Bridge" type="button" :aria-pressed="isSleeping" @click="isSleeping = true">Sleeping <span class="numbers">{{ number(players?.sleeping.length ?? 0) }}</span></button>
      </div>
      <input v-model="search" type="search" class="field own-row" placeholder="Name or Steam ID" aria-label="Find a player by name or Steam ID" />
    </div>

    <div v-if="shown.length" class="columns">
      <div class="list-head player" role="group" aria-label="Order by">
        <SortHead :sort="sort" by="name" is-plain />
        <SortHead :sort="sort" by="ping" is-plain is-right />
        <SortHead :sort="sort" by="time" is-plain is-right />
        <SortHead :sort="sort" by="health" is-plain />
      </div>
      <VirtualList :items="shown" :row-height="33" label="Players" :order="sort.order">
        <template #default="{ item: { player } }">
          <button type="button" class="row-button player" :aria-pressed="player.steamId === detail" @click="pick(player.steamId === detail ? '' : player.steamId)">
            <span class="who">
              <b class="ellipsis">{{ player.name || 'No name' }}</b>
              <span class="tags">
                <span v-if="player.team" class="tag">{{ player.team.leader === player.steamId ? 'Leads a team' : 'Team' }} of {{ player.team.members.length }}</span>
                <span v-if="player.ping < 0" class="tag">Sleeping</span>
                <span v-if="player.violationLevel >= 1" class="tag warn" title="Rust’s own cheat checks add to this">Violations {{ player.violationLevel.toFixed(0) }}</span>
              </span>
            </span>
            <span class="numbers cell">{{ player.ping < 0 ? '' : `${player.ping} ms` }}</span>
            <span class="numbers cell">{{ player.ping < 0 ? '' : duration(player.connectedSeconds) }}</span>
            <span class="health numbers" :title="`Health ${player.health.toFixed(0)}`"
              ><i><i :style="{ width: `${Math.min(100, player.health)}%` }" /></i>{{ player.health.toFixed(0) }}</span
            >
          </button>
        </template>
      </VirtualList>
    </div>
    <Notice v-else-if="problem" title="The player list didn’t arrive" :text="problem" />
    <Notice v-else-if="!players" title="Loading players" is-loading />
    <Notice v-else-if="search.trim()" title="Nobody matches" :text="`Searched ${plural(everyone.length, 'player')} by name and Steam ID. Someone who isn’t on the map anymore isn’t in here.`" />
    <Notice v-else :title="isSleeping ? 'Nobody is sleeping' : 'Nobody is online'" text="The list updates by itself." />

    <PlayerWindow v-if="picked" :key="picked.steamId" :player="picked" :everyone="everyone" @close="pick('')" />
  </div>
</template>

<style scoped>
.player {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 72px 84px 110px;
  align-items: center;
  gap: 12px;
}

.row-button.player {
  min-height: 32px;
}

.who {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.who b {
  font-weight: 580;
}

.tags {
  display: flex;
  flex: none;
  gap: 6px;
}

.cell {
  color: var(--muted);
  font-size: 13px;
  text-align: right;
}

.health {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 12.5px;
}

.health > i {
  flex: 1;
  height: 4px;
  overflow: hidden;
  border-radius: var(--radius);
  background: var(--line-strong);
}

.health i i {
  display: block;
  height: 100%;
  background: var(--good);
}

@media (max-width: 800px) {
  .row-button.player {
    grid-template-columns: auto auto minmax(0, 1fr) 84px;
    gap: 0 12px;
    min-height: 60px;
  }

  .who {
    grid-column: 1 / 4;
  }

  .cell {
    grid-row: 2;
    font-size: 13.5px;
    text-align: left;
  }

  .cell:empty {
    display: none;
  }

  .health {
    grid-area: 1 / 4 / 3 / 5;
  }
}
</style>
