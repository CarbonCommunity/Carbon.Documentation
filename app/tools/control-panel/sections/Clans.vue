<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import { clans, type Clan, type People } from '../../server/calls'
import { CallError } from '../../server/link'
import { day, number, plural } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf } from '../toasts'
import ClanLogo from '../ui/ClanLogo.vue'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'
import { useClanLogos } from '../use-clan-logos'
import ClanPanel from './ClanPanel.vue'

/** The server sends this many by score, and past that only those with a player on the map. */
const RANKED = 100

const { session, detail, pick } = usePanel()
const logoOf = useClanLogos()
const search = ref('')
const sort = useSort<Clan, 'name' | 'score' | 'members' | 'online' | 'created'>(
  {
    name: { label: 'Clan', value: (x) => x.name },
    score: { label: 'Score', value: (x) => x.score, isDown: true },
    members: { label: 'Members', value: (x) => x.memberCount, isDown: true },
    online: { label: 'Online', value: (x) => x.online, isDown: true },
    created: { label: 'Founded', value: (x) => x.created, isDown: true },
  },
  'score',
  (a, b) => b.score - a.score
)
const problem = ref('')
const isMissing = ref(false)
const data = shallowRef<{ isEnabled: boolean; clans: Clan[]; people: People } | null>(null)

usePoll(async () => {
  if (isMissing.value) return
  try {
    data.value = await clans(session.link)
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
    isMissing.value = !data.value && error instanceof CallError && error.kind === 'timeout'
  }
}, 15_000)

const leadersOf = (clan: Clan) => clan.leaders.map((x) => data.value?.people.get(x)?.name || x).join(', ')
/** The place by score. Equal scores share it. */
const places = computed(() => new Map((data.value?.clans ?? []).map((clan, _, all) => [clan.id, all.filter((x) => x.score > clan.score).length + 1])))
const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return sort.apply((data.value?.clans ?? []).filter((x) => !needle || x.id === needle || x.name.toLowerCase().includes(needle) || leadersOf(x).toLowerCase().includes(needle) || x.leaders.includes(needle)))
})
const picked = computed(() => data.value?.clans.find((x) => x.id === detail.value) ?? null)
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <input v-model="search" type="search" class="field" placeholder="Clan or leader" aria-label="Find a clan by its name or leader" />
      <span v-if="data" class="small-text extra-words" role="status" :title="data.clans.length >= RANKED ? `The ${RANKED} with the highest score, and the others that have a player on the map` : undefined">{{ plural(data.clans.length, 'clan') }}{{ data.clans.length >= RANKED ? ', there may be more' : '' }}</span>
    </div>

    <div v-if="shown.length" class="columns">
      <div class="list-head clan" role="group" aria-label="Order by">
        <SortHead class="first" :sort="sort" by="name" is-plain />
        <SortHead v-for="key in ['score', 'members', 'online', 'created']" :key="key" :sort="sort" :by="key" is-plain is-right />
      </div>
      <VirtualList :items="shown" :row-height="43" label="Clans" :order="sort.order">
        <template #default="{ item: clan }">
          <button type="button" class="row-button clan" :aria-pressed="clan.id === detail" @click="pick(clan.id === detail ? '' : clan.id)">
            <span class="numbers place">{{ places.get(clan.id) }}</span>
            <ClanLogo :clan="clan" :logo-of="logoOf" />
            <span class="who">
              <b class="ellipsis">{{ clan.name }}</b>
              <small class="ellipsis">{{ leadersOf(clan) ? `Led by ${leadersOf(clan)}` : 'No leader' }}</small>
            </span>
            <span class="numbers cell score">{{ number(clan.score) }}</span>
            <span class="numbers cell">{{ number(clan.memberCount) }}</span>
            <span class="numbers cell online" :class="{ good: clan.online }">{{ number(clan.online) }}</span>
            <span class="numbers cell created">{{ day(clan.created) }}</span>
          </button>
        </template>
      </VirtualList>
    </div>
    <Notice v-else-if="isMissing" title="This server doesn’t send its clans" text="It needs a newer Carbon. After an update, open this page again." />
    <Notice v-else-if="problem" title="The clans didn’t arrive" :text="problem" />
    <Notice v-else-if="!data" title="Loading clans" is-loading />
    <Notice v-else-if="!data.isEnabled" title="Clans are turned off" text="Set clan.enabled to true and restart the server to have them." />
    <Notice v-else-if="search.trim()" title="No clan matches" :text="`Searched the names and leaders of ${plural(data.clans.length, 'clan')}.`" />
    <Notice v-else title="There are no clans" text="Players make one at a clan table." />

    <ClanPanel v-if="picked" :key="picked.id" :clan="picked" :place="places.get(picked.id) ?? 0" :logo-of="logoOf" @close="pick('')" />
  </div>
</template>

<style scoped>
.clan {
  display: grid;
  grid-template-columns: 26px 36px minmax(0, 1fr) 84px 76px 64px 90px;
  align-items: center;
  gap: 10px;
}

.row-button.clan {
  min-height: 42px;
}

.first {
  grid-column: 1 / 4;
}

.place {
  color: var(--faint);
  font-size: 13px;
  text-align: right;
}

.who {
  display: grid;
  min-width: 0;
}

b {
  font-weight: 600;
}

small {
  color: var(--muted);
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

@media (max-width: 800px) {
  .row-button.clan {
    grid-template-columns: 36px minmax(0, 1fr) auto;
  }

  .place,
  .score,
  .online,
  .created {
    display: none;
  }
}
</style>
