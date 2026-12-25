<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'
import { computed, ref } from 'vue'
import { duration, number } from '../../format'
import { usePanel, usePoll } from '../../panel'
import { messageOf } from '../../toasts'

const { session, open } = usePanel()

/** The rest is under Players. */
const MAX_SHOWN = 60
const problem = ref('')

usePoll(async () => {
  try {
    await session.refreshPlayers()
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}, 5000)

const online = computed(() => session.data.players?.online ?? [])
const sleeping = computed(() => session.data.players?.sleeping.length ?? 0)
/** Who came last is first. */
const shown = computed(() => [...online.value].sort((a, b) => a.connectedSeconds - b.connectedSeconds).slice(0, MAX_SHOWN))
</script>

<template>
  <section class="card" aria-labelledby="online">
    <header>
      <h3 id="online">Online</h3>
      <span v-if="session.data.players" class="muted numbers">{{ number(online.length) }}<template v-if="sleeping">, {{ number(sleeping) }} sleeping</template></span>
      <button type="button" class="more" @click="open('players')">All players<ArrowRight :size="14" /></button>
    </header>
    <ul v-if="shown.length" class="list">
      <li v-for="player in shown" :key="player.steamId">
        <button type="button" class="line" title="Look at, kick or ban this player" @click="open('players', player.steamId)">
          <b class="ellipsis">{{ player.name || player.steamId }}</b>
          <span class="numbers muted">{{ player.ping }} ms</span>
          <span class="numbers muted" title="Here for">{{ duration(player.connectedSeconds) }}</span>
        </button>
      </li>
      <li v-if="online.length > shown.length" class="rest small-text">And {{ number(online.length - shown.length) }} more.</li>
    </ul>
    <p v-else class="empty">{{ session.data.players ? 'Nobody is online. Who joins shows up here.' : problem || 'Loading players' }}</p>
  </section>
</template>

<style scoped>
.line {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 56px 64px;
  gap: 8px;
  align-items: center;
  width: 100%;
  min-height: 28px;
  padding: 3px 12px;
  text-align: left;
}

.line:hover {
  background: var(--surface);
}

.line:focus-visible {
  outline-offset: -2px;
}

.line b {
  font-weight: 560;
}

.line span {
  text-align: right;
  white-space: nowrap;
}

.rest {
  padding: 5px 12px;
}

@media (pointer: coarse) {
  .line {
    min-height: 40px;
  }
}
</style>
