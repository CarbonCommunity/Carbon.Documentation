<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import CopyButton from '../../../content/CopyButton.vue'
import { teams, type People, type Person, type Team } from '../../server/calls'
import { CallError } from '../../server/link'
import { duration, number, plural } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf } from '../toasts'
import Notice from '../ui/Notice.vue'
import PersonLine from '../ui/PersonLine.vue'
import SidePanel from '../ui/SidePanel.vue'
import VirtualList from '../ui/VirtualList.vue'

interface Row {
  id: string
  team: Team
  leader: string
  online: number
}

const { session, detail, pick } = usePanel()
const search = ref('')
const sort = useSort<Row, 'leader' | 'size' | 'online'>(
  {
    leader: { label: 'Leader', value: (x) => x.leader },
    size: { label: 'Members', value: (x) => x.team.members.length, isDown: true },
    online: { label: 'Online', value: (x) => x.online, isDown: true },
  },
  'size',
  (a, b) => b.online - a.online || b.team.members.length - a.team.members.length
)
const problem = ref('')
const data = shallowRef<{ maxSize: number; teams: Team[]; people: People } | null>(null)
/** An older Carbon only says who is in a team with someone on the map. */
const isOlder = ref(false)

async function fromPlayers() {
  const { online, sleeping } = await session.refreshPlayers()
  const people: People = new Map()
  const found = new Map<string, Team>()
  for (const player of [...online, ...sleeping]) {
    people.set(player.steamId, { steamId: player.steamId, name: player.name, presence: player.ping < 0 ? 'sleeping' : 'online' })
    if (player.team) found.set(player.team.leader, { id: player.team.leader, name: '', leader: player.team.leader, age: 0, members: player.team.members, invites: [] })
  }
  return { maxSize: 0, teams: [...found.values()], people }
}

usePoll(async () => {
  try {
    if (!isOlder.value) {
      try {
        data.value = await teams(session.link)
      } catch (error) {
        if (data.value || !(error instanceof CallError) || error.kind !== 'timeout') throw error
        isOlder.value = true
      }
    }
    if (isOlder.value) data.value = await fromPlayers()
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}, 5000)

const personOf = (steamId: string): Person => data.value?.people.get(steamId) ?? { steamId, name: '', presence: 'away' }
const nameOf = (steamId: string) => personOf(steamId).name || steamId

const rows = computed<Row[]>(() => (data.value?.teams ?? []).map((team) => ({ id: team.id, team, leader: nameOf(team.leader), online: team.members.filter((x) => personOf(x).presence === 'online').length })))
const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return sort.apply(rows.value.filter(({ team }) => !needle || team.name.toLowerCase().includes(needle) || team.members.some((x) => x === needle || nameOf(x).toLowerCase().includes(needle))))
})
const picked = computed(() => rows.value.find((x) => x.id === detail.value) ?? null)
const others = computed(() => picked.value?.team.members.filter((x) => x !== picked.value?.team.leader) ?? [])
const sizeOf = (team: Team) => `${team.members.length}${data.value?.maxSize ? ` / ${data.value.maxSize}` : ''}`
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <input v-model="search" type="search" class="field" placeholder="Any member or Steam ID" aria-label="Find a team by any member or Steam ID" />
      <span v-if="data" class="small-text extra-words" role="status">{{ plural(rows.length, 'team') }}</span>
    </div>

    <div v-if="shown.length" class="columns">
      <div class="list-head team" role="group" aria-label="Order by">
        <SortHead :sort="sort" by="leader" is-plain />
        <SortHead :sort="sort" by="size" is-plain is-right />
        <SortHead :sort="sort" by="online" is-plain is-right />
      </div>
      <VirtualList :items="shown" :row-height="43" label="Teams" :order="sort.order">
        <template #default="{ item: { id, team, leader, online } }">
          <button type="button" class="row-button team" :aria-pressed="id === detail" @click="pick(id === detail ? '' : id)">
            <span class="who">
              <b class="ellipsis">{{ leader }}</b>
              <small class="ellipsis">{{ team.name || 'Leader' }}</small>
            </span>
            <span class="numbers cell">{{ sizeOf(team) }}</span>
            <span class="numbers cell" :class="{ good: online }">{{ number(online) }}<span class="unit"> online</span></span>
          </button>
        </template>
      </VirtualList>
    </div>
    <Notice v-else-if="problem" title="The teams didn’t arrive" :text="problem" />
    <Notice v-else-if="!data" title="Loading teams" is-loading />
    <Notice v-else-if="search.trim()" title="No team matches" :text="`Searched the members of ${plural(rows.length, 'team')}.`" />
    <Notice v-else title="There are no teams" text="The list updates by itself." />

    <SidePanel v-if="picked" :key="picked.id" :title="picked.team.name || `Team of ${picked.leader}`" @close="pick('')">
      <dl class="facts numbers">
        <dt>Members</dt>
        <dd>{{ sizeOf(picked.team) }}, {{ number(picked.online) }} online</dd>
        <template v-if="!isOlder">
          <dt>Together for</dt>
          <dd title="Counted from the server’s last start at the earliest">{{ duration(picked.team.age) }}</dd>
          <dt>Team ID</dt>
          <dd class="with-copy">{{ picked.id }}<CopyButton :text="picked.id" label="Copy the team ID" /></dd>
        </template>
      </dl>

      <section>
        <h3>Leader</h3>
        <ul><PersonLine :person="personOf(picked.team.leader)" /></ul>
      </section>
      <section v-if="others.length">
        <h3>Members</h3>
        <ul><PersonLine v-for="steamId in others" :key="steamId" :person="personOf(steamId)" /></ul>
      </section>
      <section v-if="picked.team.invites.length">
        <h3>Invited</h3>
        <ul><PersonLine v-for="steamId in picked.team.invites" :key="steamId" :person="personOf(steamId)" /></ul>
      </section>
      <p v-if="isOlder" class="small-text older">This server’s Carbon only sends the teams of players on the map. A newer one also knows the names of the others and who is invited.</p>
    </SidePanel>
  </div>
</template>

<style scoped>
.team {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 120px 84px;
  align-items: center;
  gap: 12px;
}

.row-button.team {
  min-height: 42px;
}

/* The heading says it, where there is one above the column. */
.unit {
  display: none;
}

.who {
  display: grid;
  min-width: 0;
}

b {
  font-weight: 580;
}

small {
  color: var(--faint);
  font-size: 12.5px;
}

.cell {
  color: var(--muted);
  font-size: 13px;
  text-align: right;
}

.cell.good {
  color: var(--good);
}

.facts {
  margin-top: 12px;
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

section {
  margin-top: 16px;
}

h3 {
  font-size: 13px;
}

ul {
  display: grid;
  gap: 8px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.older {
  margin-top: 16px;
}

@media (max-width: 800px) {
  .team {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }

  .unit {
    display: inline;
  }
}
</style>
