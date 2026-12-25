<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { clanDetails, type Clan, type ClanDetails, type Person } from '../../server/calls'
import { describeLog, nameOfScore, RIGHT_NAMES } from '../clan-text'
import { clock, date, number } from '../format'
import { usePanel, usePoll } from '../panel'
import { messageOf } from '../toasts'
import ClanLogo from '../ui/ClanLogo.vue'
import PersonLine from '../ui/PersonLine.vue'
import SidePanel from '../ui/SidePanel.vue'
import type { ClanLogos } from '../use-clan-logos'

const props = defineProps<{ clan: Clan; place: number; logoOf: ClanLogos }>()
const emit = defineEmits<{ close: [] }>()
const { session, can } = usePanel()

const TABS = { members: 'Members', roles: 'Roles', score: 'Score', log: 'Log', chat: 'Chat' } as const
const tab = ref<keyof typeof TABS>('members')
const tabs = computed(() => (Object.keys(TABS) as (keyof typeof TABS)[]).filter((x) => x !== 'chat' || can('chat_view')))

const details = shallowRef<ClanDetails | null>(null)
const problem = ref('')
usePoll(async () => {
  try {
    const found = await clanDetails(session.link, props.clan.id)
    // Another clan that was opened just before can still be answered.
    if (found && found.id !== props.clan.id) return
    details.value = found
    problem.value = found ? '' : 'It was disbanded.'
  } catch (error) {
    problem.value = messageOf(error)
  }
}, 10_000)

/** The latest of both, the list is asked for less often. */
const summary = computed(() => details.value ?? props.clan)
const personOf = (steamId: string): Person => details.value?.people.get(steamId) ?? { steamId, name: '', presence: 'away' }
const nameOf = (steamId: string) => personOf(steamId).name || steamId
/** In a log, only some of the values are Steam IDs. */
const nameIn = (text: string) => details.value?.people.get(text)?.name || text
const roles = computed(() => new Map(details.value?.roles.map((x) => [x.id, x])))
const roleOf = (role: number) => roles.value.get(role)?.name ?? ''
const countOf = (role: number) => details.value?.members.filter((x) => x.role === role).length ?? 0
</script>

<template>
  <SidePanel :title="summary.name" @close="emit('close')">
    <div class="head">
      <ClanLogo class="big" :clan="summary" :logo-of="logoOf" />
      <dl class="facts numbers">
        <dt>Score</dt>
        <dd>{{ number(summary.score) }}, place {{ place }}</dd>
        <dt>Members</dt>
        <dd>{{ number(summary.memberCount) }}{{ summary.maxMembers ? ` / ${number(summary.maxMembers)}` : '' }}, {{ number(summary.online) }} online</dd>
        <dt>Founded</dt>
        <dd>{{ date(summary.created) }}<template v-if="details && details.creator !== '0'"> by {{ nameOf(details.creator) }}</template></dd>
        <template v-if="summary.color">
          <dt>Color</dt>
          <dd><i class="swatch" :style="{ background: summary.color }" />{{ summary.color }}</dd>
        </template>
        <dt>Clan ID</dt>
        <dd class="with-copy">{{ summary.id }}<CopyButton :text="summary.id" label="Copy the clan ID" /></dd>
      </dl>
    </div>

    <p v-if="problem" class="small-text note" role="status">{{ problem }}</p>
    <p v-else-if="!details" class="small-text note" role="status">Loading</p>

    <template v-if="details">
      <section v-if="details.motd">
        <h3>Message of the day</h3>
        <p class="motd">{{ details.motd }}</p>
        <p class="small-text">{{ nameOf(details.motdAuthor) }}, {{ date(details.motdTime) }}</p>
      </section>

      <div class="segments" role="group" aria-label="What to show">
        <button v-for="key in tabs" :key="key" type="button" :aria-pressed="tab === key" @click="tab = key">{{ TABS[key] }}</button>
      </div>

      <template v-if="tab === 'members'">
        <ul>
          <PersonLine v-for="member in details.members" :key="member.steamId" :person="personOf(member.steamId)" :tag="roleOf(member.role)">
            <template v-if="personOf(member.steamId).presence !== 'online'">, last seen {{ date(member.lastSeen) }}</template>
            <br />Joined {{ date(member.joined) }}
            <template v-if="member.notes"><br /><span class="notes">{{ member.notes }}</span></template>
          </PersonLine>
        </ul>
        <section v-if="details.invites.length">
          <h3>Invited</h3>
          <ul>
            <PersonLine v-for="invite in details.invites" :key="invite.steamId" :person="personOf(invite.steamId)"><br />By {{ nameOf(invite.recruiter) }}, {{ date(invite.time) }}</PersonLine>
          </ul>
        </section>
      </template>

      <ul v-else-if="tab === 'roles'">
        <li v-for="role in details.roles" :key="role.id">
          <p class="line">
            <b>{{ role.name }}</b
            ><span class="small-text numbers">{{ number(countOf(role.id)) }} {{ countOf(role.id) === 1 ? 'member' : 'members' }}</span>
          </p>
          <p class="small-text">{{ role.rank === 1 ? 'May do everything, also change the roles and disband the clan' : role.rights.map((x) => RIGHT_NAMES[x]).join(', ') || 'Has no rights' }}</p>
        </li>
      </ul>

      <template v-else-if="tab === 'score'">
        <p v-if="!details.scores.length" class="small-text note">Nothing earned them score yet.</p>
        <ul>
          <li v-for="(score, i) in details.scores" :key="i">
            <p class="line">
              <span>{{ nameOfScore(score.type) }}{{ score.multiplier > 1 ? `, ${number(score.multiplier)} times` : '' }}</span
              ><b class="numbers" :class="score.score < 0 ? 'bad' : 'good'">{{ score.score < 0 ? '' : '+' }}{{ number(score.score * score.multiplier) }}</b>
            </p>
            <p class="small-text">
              <template v-if="score.steamId !== '0'">{{ nameOf(score.steamId) }}, </template><template v-if="score.otherSteamId !== '0'">against {{ nameOf(score.otherSteamId) }}, </template>{{ date(score.time) }}
            </p>
          </li>
        </ul>
      </template>

      <template v-else-if="tab === 'log'">
        <p v-if="!details.logs.length" class="small-text note">The log is empty.</p>
        <ul>
          <li v-for="(log, i) in details.logs" :key="i">
            <p class="text">{{ describeLog(log, nameIn) }}</p>
            <p class="small-text">{{ date(log.time) }}</p>
          </li>
        </ul>
      </template>

      <template v-else>
        <p v-if="!details.chat.length" class="small-text note">Nobody said anything since the server started.</p>
        <ul>
          <li v-for="(message, i) in details.chat" :key="i" class="text">
            <time class="small-text numbers">{{ clock(message.time) }}</time> <b>{{ message.name || nameOf(message.steamId) }}</b> {{ message.message }}
          </li>
        </ul>
      </template>
    </template>
  </SidePanel>
</template>

<style scoped>
.head {
  display: grid;
  gap: 16px;
  margin-top: 16px;
}

.big {
  width: 112px;
}

.swatch {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 6px;
  border-radius: var(--radius);
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

.note {
  margin-top: 16px;
}

section {
  margin-top: 24px;
}

h3 {
  font-size: 15px;
}

.motd {
  margin: 6px 0 4px;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.segments {
  margin: 24px 0 16px;
}

ul {
  display: grid;
  gap: 14px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.line {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

b {
  font-weight: 560;
}

.good {
  color: var(--good);
}

.bad {
  color: var(--bad);
}

.notes {
  color: var(--text);
}

.text {
  overflow-wrap: anywhere;
}
</style>
