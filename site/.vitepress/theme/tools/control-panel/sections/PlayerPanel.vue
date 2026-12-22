<script setup lang="ts">
import { computed } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import type { Player } from '../../server/calls'
import { ask } from '../ask'
import { duration, quote } from '../format'
import { usePanel } from '../panel'
import { change } from '../toasts'
import SidePanel from '../ui/SidePanel.vue'
import Inventory from './Inventory.vue'

const props = defineProps<{ player: Player; everyone: Player[] }>()
const emit = defineEmits<{ close: [] }>()
const { session, can, open, pick } = usePanel()

const isOnline = computed(() => props.player.ping >= 0)
const name = computed(() => props.player.name || props.player.steamId)
const address = computed(() => (props.player.address === 'hidden' ? '' : props.player.address.replace(/:\d+$/, '')))
const hasBorrowed = computed(() => props.player.ownerSteamId !== '0' && props.player.ownerSteamId !== props.player.steamId)
const team = computed(() => props.player.team?.members.map((steamId) => ({ steamId, player: props.everyone.find((x) => x.steamId === steamId) })) ?? [])

const isGone = async () => !(await session.refreshPlayers()).online.some((x) => x.steamId === props.player.steamId)

async function kick() {
  const reason = await ask({ title: `Kick ${name.value}?`, text: 'They’re disconnected and can join again right away. Everyone sees it in the chat.', confirm: 'Kick', isDangerous: true, input: { label: 'Reason, shown to the player', value: '' } })
  if (reason === null) return
  const target = name.value
  await change({ write: () => session.run(`kick ${props.player.steamId} ${quote(reason || 'No reason given')}`), check: isGone, done: `${target} was kicked`, failed: `${target} is still online. The console shows what the server said.` })
}

async function ban() {
  const reason = await ask({ title: `Ban ${name.value}?`, text: 'They can’t join this server again until you run unban with their Steam ID.', confirm: 'Ban', isDangerous: true, input: { label: 'Reason, shown to the player', value: '' } })
  if (reason === null) return
  const { steamId } = props.player
  const target = name.value
  let isBanned = false
  const stop = session.link.on('ConsoleLog', (r) => {
    const line = r.string()
    if (line.includes(steamId) && /banned/i.test(line)) isBanned = true
  })
  await change({ write: () => session.run(`banid ${steamId} ${quote(target)} ${quote(reason || 'No reason given')}`), check: async () => isBanned && (await isGone()), done: `${target} is banned`, failed: `The server didn’t confirm the ban of ${target}. Look in the console.` })
  stop()
}
</script>

<template>
  <SidePanel :title="name" @close="emit('close')">
    <div class="group">
      <dl class="facts numbers">
        <dt>Steam ID</dt>
        <dd class="with-copy">{{ player.steamId }} <CopyButton :text="player.steamId" label="Copy the Steam ID" /></dd>
        <template v-if="address">
          <dt>IP address</dt>
          <dd class="with-copy">{{ address }} <CopyButton :text="address" label="Copy the IP address" /></dd>
        </template>
        <template v-if="hasBorrowed">
          <dt>Game owned by</dt>
          <dd><a class="link" :href="`https://steamcommunity.com/profiles/${player.ownerSteamId}`" target="_blank" rel="noopener">{{ player.ownerSteamId }}</a> (family sharing)</dd>
        </template>
        <dt>Status</dt>
        <dd>{{ isOnline ? `Online for ${duration(player.connectedSeconds)}` : 'Sleeping' }}</dd>
        <template v-if="isOnline">
          <dt>Ping</dt>
          <dd>{{ player.ping }} ms</dd>
        </template>
        <dt>Health</dt>
        <dd>{{ player.health.toFixed(0) }}</dd>
        <template v-if="player.violationLevel > 0">
          <dt>Violations</dt>
          <dd>{{ player.violationLevel.toFixed(1) }}</dd>
        </template>
      </dl>
    </div>

    <div class="group actions">
      <a class="button small" :href="`https://steamcommunity.com/profiles/${player.steamId}`" target="_blank" rel="noopener">Steam profile</a>
      <button v-if="can('permissions_view')" type="button" class="button small" @click="open('permissions', `user:${player.steamId}`)">Permissions</button>
      <button v-if="can('entities_view')" type="button" class="button small" @click="open('entities', player.entityId)">Health, food and position</button>
      <template v-if="can('console_input')">
        <button v-if="isOnline" type="button" class="button small danger" @click="kick">Kick</button>
        <button type="button" class="button small danger" @click="ban">Ban</button>
      </template>
    </div>

    <div v-if="team.length" class="group">
      <h3>Team</h3>
      <ul>
        <li v-for="member in team" :key="member.steamId">
          <span v-if="member.steamId === player.steamId">{{ name }}</span>
          <button v-else-if="member.player" type="button" class="link" @click="pick(member.steamId)">{{ member.player.name }}</button>
          <span v-else class="numbers muted">{{ member.steamId }}</span>
          <span v-if="member.steamId === player.team!.leader" class="tag">Leader</span>
          <span v-if="member.player && member.player.ping < 0" class="tag">Sleeping</span>
        </li>
      </ul>
    </div>

    <div v-if="can('players_inventory')" class="group"><Inventory :steam-id="player.steamId" /></div>
  </SidePanel>
</template>

<style scoped>
.group {
  padding: 18px 0;
  border-bottom: 1px solid var(--line);
}

.group:last-child {
  border: 0;
}

h3 {
  margin-bottom: 8px;
  font-size: 15px;
}

.with-copy {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 22px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

ul {
  display: grid;
  gap: 4px;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
