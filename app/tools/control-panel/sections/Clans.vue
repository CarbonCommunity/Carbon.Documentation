<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { clans, type Clan, type People } from '../../server/calls'
import { CallError } from '../../server/link'
import { number, plural } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf } from '../toasts'
import ClanLogo from '../ui/ClanLogo.vue'
import Notice from '../ui/Notice.vue'
import VirtualList from '../ui/VirtualList.vue'
import { useClanLogos } from '../use-clan-logos'
import ClanPanel from './ClanPanel.vue'

const SORTS = {
  score: ['Highest score', (a: Clan, b: Clan) => b.score - a.score],
  members: ['Most members', (a: Clan, b: Clan) => b.memberCount - a.memberCount],
  online: ['Most online', (a: Clan, b: Clan) => b.online - a.online],
  name: ['Name', (a: Clan, b: Clan) => a.name.localeCompare(b.name)],
  created: ['Newest', (a: Clan, b: Clan) => b.created - a.created],
} as const
/** The server sends this many by score, and past that only those with a player on the map. */
const RANKED = 100

const { session, detail, pick } = usePanel()
const logoOf = useClanLogos()
const search = ref('')
const sort = ref<keyof typeof SORTS>('score')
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
  return (data.value?.clans ?? []).filter((x) => !needle || x.id === needle || x.name.toLowerCase().includes(needle) || leadersOf(x).toLowerCase().includes(needle) || x.leaders.includes(needle)).sort(SORTS[sort.value][1])
})
const picked = computed(() => data.value?.clans.find((x) => x.id === detail.value) ?? null)
</script>

<template>
  <div class="section">
    <div class="toolbar">
      <input v-model="search" type="search" class="field" placeholder="Clan or leader" aria-label="Find a clan by its name or leader" />
      <span v-if="data" class="small-text extra-words" role="status" :title="data.clans.length >= RANKED ? `The ${RANKED} with the highest score, and the others that have a player on the map` : undefined">{{ plural(data.clans.length, 'clan') }}{{ data.clans.length >= RANKED ? ', there may be more' : '' }}</span>
      <select v-model="sort" class="field end" aria-label="Order">
        <option v-for="(option, key) in SORTS" :key="key" :value="key">{{ option[0] }}</option>
      </select>
    </div>

    <VirtualList v-if="shown.length" :items="shown" :row-height="43" label="Clans">
      <template #default="{ item: clan }">
        <button type="button" class="row-button clan" :aria-pressed="clan.id === detail" @click="pick(clan.id === detail ? '' : clan.id)">
          <span class="numbers place">{{ places.get(clan.id) }}</span>
          <ClanLogo :clan="clan" :logo-of="logoOf" />
          <span class="who">
            <b class="ellipsis">{{ clan.name }}</b>
            <small class="ellipsis">{{ leadersOf(clan) ? `Led by ${leadersOf(clan)}` : 'No leader' }}</small>
          </span>
          <span class="numbers cell score">{{ number(clan.score) }} score</span>
          <span class="numbers cell">{{ number(clan.memberCount) }} <span class="unit">{{ clan.memberCount === 1 ? 'member' : 'members' }}</span></span>
          <span class="numbers cell online" :class="{ good: clan.online }">{{ number(clan.online) }} online</span>
        </button>
      </template>
    </VirtualList>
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
  grid-template-columns: 26px 36px minmax(0, 1fr) 110px 96px 76px;
  align-items: center;
  gap: 10px;
  min-height: 42px;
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
  .clan {
    grid-template-columns: 36px minmax(0, 1fr) auto;
  }

  .place,
  .score,
  .online,
  .unit {
    display: none;
  }
}
</style>
