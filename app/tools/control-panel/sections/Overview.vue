<script lang="ts">
import { ref } from 'vue'

/** The number in the large chart. Stays while other sections are open. */
const picked = ref('players')
</script>

<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'
import { computed } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { bytes, duration, number } from '../format'
import { useNow } from '../now'
import { usePanel, usePoll } from '../panel'
import type { Sample } from '../session'
import { messageOf, toast } from '../toasts'
import LiveChart from '../ui/LiveChart.vue'
import Notice from '../ui/Notice.vue'
import RustText from '../ui/RustText.vue'
import Sparkline from '../ui/Sparkline.vue'
import { usePluginCosts } from '../use-plugin-costs'
import { dayIn, daysAgo, nextForcedWipe } from '../wipe'
import Attention from './overview/Attention.vue'
import ChatCard from './overview/ChatCard.vue'
import PlayersCard from './overview/PlayersCard.vue'
import PluginsCard from './overview/PluginsCard.vue'
import ServerActions from './overview/ServerActions.vue'
import { useAttention } from './overview/attention'

const panel = usePanel()
const { session, can, open, entry } = panel
const now = useNow()
const info = computed(() => session.data.info)
const megabytes = (value: number) => bytes(value * 1024 * 1024)
const perSecond = (value: number) => `${bytes(value)}/s`

/** What Rust sends when the host wrote nothing. */
const NO_DESCRIPTION = 'No server description has been provided.'
/** The host writes line breaks as \n in server.description. */
const description = computed(() => {
  const text = session.data.description.replaceAll('\\n', '\n').trim()
  return text === NO_DESCRIPTION ? '' : text
})
const hasMap = computed(() => can('map_view'))
/** "Carbon Minimal 3.0.0/linux/…" to "Minimal 3.0.0". */
const carbon = computed(() => session.data.carbon.split('/')[0].replace(/^Carbon /, ''))
const isBooting = computed(() => session.isBooting)

// ---------- What is going on ----------

const costOf = usePluginCosts(session, 30_000)
// Older versions of Carbon don't announce plugins that failed.
usePoll(() => (can('plugins_view') && !session.busyPlugins.size && !isBooting.value ? session.refreshPlugins() : undefined), 30_000)
const { matters, checked } = useAttention(panel, now, costOf)

const restartsIn = computed(() => session.restartsIn(now.value))
/** Only the console says how long is left. */
const isRestarting = computed(() => restartsIn.value !== null || (!can('console_view') && !!info.value?.isRestarting))
function stopRestart() {
  try {
    session.stopRestart()
    toast('good', 'Told the server to stop the restart')
  } catch (error) {
    toast('bad', `The command wasn’t sent. ${messageOf(error)}`)
  }
}

const wipedOn = computed(() => info.value && dayIn(info.value.saveCreated, info.value.gameTime, now.value))
const wiped = computed(() => (wipedOn.value ? daysAgo(wipedOn.value, now.value) : ''))
const wipe = computed(() => nextForcedWipe(now.value))
const wipeDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// ---------- The numbers ----------

interface Metric {
  id: string
  label: string
  /** Beside the value in the tile. */
  note?: string
  value: number
  of: (sample: Sample) => number
  format: (value: number) => string
  max?: number
  unit?: number
  isWhole?: boolean
  color: string
}

const metrics = computed((): Metric[] => {
  const x = info.value
  if (!x) return []
  return [
    { id: 'players', label: 'Players', note: `of ${number(x.maxPlayers)}${x.queued ? `, ${number(x.queued)} waiting` : ''}`, value: x.players, of: (s) => s.players, format: number, max: x.maxPlayers, isWhole: true, color: 'var(--ember)' },
    { id: 'fps', label: 'Server FPS', value: x.framerate, of: (s) => s.framerate, format: number, max: 60, isWhole: true, color: 'var(--good)' },
    { id: 'memory', label: 'Memory', value: x.memory * 1024 * 1024, of: (s) => s.memory * 1024 * 1024, format: bytes, unit: 1024, color: 'var(--info)' },
    { id: 'sent', label: 'Sent to players', value: x.networkOut, of: (s) => s.networkOut, format: perSecond, unit: 1024, max: 1024, color: 'var(--warn)' },
    { id: 'entities', label: 'Entities', value: x.entities, of: (s) => s.entities, format: number, isWhole: true, color: 'var(--muted)' },
  ]
})
const metric = computed(() => metrics.value.find((x) => x.id === picked.value) ?? metrics.value[0])
const points = computed(() => session.samples.map((x) => ({ at: x.at, value: metric.value.of(x) })))
const range = computed(() => {
  const values = points.value.map((x) => x.value)
  if (values.length === 0) return []
  const { format } = metric.value
  return [
    ['Lowest', format(Math.min(...values))],
    ['Average', format(values.reduce((sum, x) => sum + x, 0) / values.length)],
    ['Highest', format(Math.max(...values))],
  ]
})

interface Fact {
  name: string
  value: string
  title?: string
  /** The section with more about it. */
  section?: string
}

/** The server writes dates in its own language, so only the time is taken out, and only where it is easy to tell. */
const timeIn = (text: string) => /\b(\d{1,2}:\d{2})(?::\d{2})?(\s?[AP]M)?/i.exec(text)?.slice(1).filter(Boolean).join('') ?? text

const groups = computed((): { title: string; facts: Fact[] }[] => {
  const x = info.value
  if (!x) return []
  const worldSize = session.data.map?.info.worldSize
  const groups: { title: string; facts: Fact[] }[] = [
    {
      title: 'Session',
      facts: [
        { name: 'Uptime', value: duration(x.uptime) },
        { name: 'In the queue', value: number(x.queued) },
        { name: 'Joining', value: number(x.joining) },
        { name: 'Reserved slots', value: x.reservedSlots ? number(x.reservedSlots) : 'None' },
      ],
    },
    {
      title: 'World',
      facts: [
        { name: 'Map', value: x.map, section: hasMap.value ? 'map' : undefined },
        ...(worldSize ? [{ name: 'Size', value: `${number(worldSize)} m` }] : []),
        { name: 'Wiped', value: wiped.value || x.saveCreated, title: x.saveCreated },
        { name: 'Next monthly wipe', value: wipeDate.format(wipe.value), title: 'Rust’s update on the first Thursday of the month, usually at 19:00 in London. In your time.' },
        { name: 'In-game time', value: timeIn(x.gameTime), title: x.gameTime },
        { name: 'Entities', value: number(x.entities), section: can('entities_view') ? 'entities' : undefined },
      ],
    },
    {
      title: 'System',
      facts: [
        { name: 'Carbon', value: carbon.value || 'Unknown', title: session.data.carbon },
        { name: 'Rust protocol', value: x.protocol },
        { name: 'Machine memory', value: megabytes(x.memorySystem) },
        { name: 'Garbage collections', value: number(x.collections) },
      ],
    },
  ]
  // Only Carbon's version is known this early. The rest stands in for what comes, and is blurred.
  if (isBooting.value) for (const group of groups) group.facts = group.facts.map(({ name, value }, i) => ({ name, value: name === 'Carbon' ? value : '0'.repeat(4 + ((i * 5) % 7)) }))
  return groups
})
const asText = computed(() => groups.value.map(({ title, facts }) => [title, ...facts.map((x) => `  ${x.name}: ${x.value}`)].join('\n')).join('\n'))
</script>

<template>
  <div class="scroll dashboard">
    <Notice v-if="!info" title="Loading the server’s numbers" is-loading />
    <div v-else class="overview" :class="{ booting: isBooting }">
      <div class="top">
        <p v-if="isRestarting" class="restart numbers" role="status">
          <b>{{ restartsIn === null ? 'Counting down to a restart' : restartsIn ? `Restarting in ${duration(restartsIn)}` : 'Restarting now' }}</b>
          <button v-if="can('console_input') && restartsIn !== 0" type="button" class="button small" @click="stopRestart">Stop the restart</button>
        </p>
        <p v-else-if="!isBooting" class="glance numbers">
          <span>Up for <b>{{ duration(info.uptime) }}</b></span>
          <span v-if="wiped" :title="info.saveCreated">Wiped <b>{{ wiped }}</b></span>
          <span :title="wipeDate.format(wipe)">Next monthly wipe in <b>{{ duration((wipe - now) / 1000) }}</b></span>
          <span>In the game it’s <b :title="info.gameTime">{{ timeIn(info.gameTime) }}</b></span>
        </p>
        <ServerActions v-if="can('console_input') && !isBooting" :is-restarting="isRestarting" />
      </div>

      <div class="now">
        <section class="live" :class="{ blurred: isBooting }" :inert="isBooting" aria-label="Live numbers">
          <div class="tiles numbers">
            <button v-for="x in metrics" :key="x.id" type="button" class="tile" :style="{ '--line-color': x.color }" :aria-pressed="x.id === metric.id" @click="picked = x.id">
              <span class="label">{{ x.label }}</span>
              <span class="value"
                ><strong>{{ x.format(x.value) }}</strong> <small v-if="x.note">{{ x.note }}</small></span
              >
              <Sparkline :values="session.samples.map(x.of)" :max="x.max" />
            </button>
          </div>
          <div class="detail" :style="{ '--line-color': metric.color }">
            <div class="detail-head">
              <h3>{{ metric.label }}</h3>
              <dl class="range numbers">
                <div v-for="[name, value] in range" :key="name">
                  <dt>{{ name }}</dt>
                  <dd>{{ value }}</dd>
                </div>
              </dl>
            </div>
            <LiveChart :key="metric.id" :label="metric.label" :points="points" :format="metric.format" :max="metric.max" :unit="metric.unit" :is-whole="metric.isWhole" />
          </div>
        </section>
        <Attention v-if="!isBooting" :matters="matters" :checked="checked" />
      </div>

      <div v-if="!isBooting && (can('players_view') || can('chat_view') || can('chat_input') || can('plugins_view'))" class="cards">
        <PlayersCard v-if="can('players_view')" />
        <ChatCard v-if="can('chat_view') || can('chat_input')" />
        <PluginsCard v-if="can('plugins_view')" :cost-of="costOf" />
      </div>

      <section class="about" aria-label="About the server">
        <div v-if="description && !isBooting" class="description">
          <h3>Description</h3>
          <img v-if="session.data.headerImage.startsWith('https://')" :src="session.data.headerImage" alt="" referrerpolicy="no-referrer" />
          <p><RustText :text="description" /></p>
        </div>
        <div v-for="(group, i) in groups" :key="group.title">
          <div class="group-head">
            <h3>{{ group.title }}</h3>
            <CopyButton v-if="!isBooting && i === groups.length - 1" :text="asText" label="Copy these details" />
          </div>
          <dl class="rows numbers">
            <div v-for="fact in group.facts" :key="fact.name">
              <dt>{{ fact.name }}</dt>
              <dd v-if="isBooting && fact.name !== 'Carbon'"><span class="blurred" aria-hidden="true">{{ fact.value }}</span></dd>
              <dd v-else :title="fact.title">
                <button v-if="fact.section && !isBooting" type="button" class="to" :title="`Open ${fact.name}`" @click="open(fact.section)">{{ fact.value }}<ArrowRight :size="14" /></button>
                <template v-else>{{ fact.value }}</template>
              </dd>
            </div>
          </dl>
        </div>
      </section>
      <p v-if="!entry.saved.Bridge" class="hint muted">
        WebRCON gives you the console, chat and players. For the rest, turn on Carbon’s web panel on the server and switch to Bridge in <button type="button" class="link" @click="open('settings')">Settings</button>.
      </p>
    </div>
  </div>
</template>

<style scoped>
.dashboard {
  height: 100%;
  container-type: inline-size;
}

.overview {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--line);
}

.top:empty {
  display: none;
}

.glance {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 18px;
  color: var(--muted);
}

.glance b {
  color: var(--text);
  font-weight: 600;
}

.restart {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  color: var(--warn);
}

.now {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  border-bottom: 1px solid var(--line);
}

.booting .now {
  grid-template-columns: minmax(0, 1fr);
}

/* As tall as what is beside it. What doesn't fit scrolls. */
.now > .card {
  contain: size;
  border-left: 1px solid var(--line);
}

/* Takes the height that is left. */
.cards {
  display: grid;
  flex: 1 0 300px;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  border-bottom: 1px solid var(--line);
}

.cards > .card {
  contain: size;
}

.card + .card {
  border-left: 1px solid var(--line);
}

/* What the cards have in common. Their own elements are out of reach otherwise. */
.overview :deep(.card) {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.overview :deep(.card > header) {
  display: flex;
  flex: none;
  align-items: baseline;
  gap: 8px;
  padding: 9px 12px 6px;
}

.overview :deep(.card > .list) {
  flex: 1;
  min-height: 0;
  margin: 0;
  overflow-y: auto;
  list-style: none;
}

.overview :deep(.card > ul.list) {
  padding-inline: 0;
}

.overview :deep(.card > .empty) {
  flex: 1;
  padding: 2px 12px 12px;
  color: var(--muted);
}

.overview :deep(.more) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  color: var(--muted);
  font-size: 12.5px;
}

.overview :deep(.more:hover) {
  color: var(--ember-hover);
}

.blurred {
  filter: blur(5px);
  opacity: 0.6;
  user-select: none;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.tile {
  display: grid;
  align-content: start;
  gap: 4px;
  min-width: 0;
  padding: 10px 12px 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.tile + .tile {
  border-left: 1px solid var(--line);
}

.detail {
  padding: 12px;
}

.tile:hover {
  background: var(--surface);
}

/* The picked tile opens into the chart below it. */
.tile[aria-pressed='true'] {
  border-bottom-color: transparent;
  box-shadow: inset 0 2px var(--line-color);
}

.tile[aria-pressed='false'] svg {
  opacity: 0.6;
}

.tile:focus-visible {
  outline-offset: -2px;
}

.label {
  color: var(--muted);
  font-size: 12.5px;
}

.value {
  white-space: nowrap;
}

.value strong {
  font-size: 18px;
  font-weight: 620;
  line-height: 1.3;
}

.value small {
  color: var(--muted);
  font-size: 12.5px;
}

.tile svg {
  margin-top: 4px;
}

.detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 14px;
  margin-bottom: 22px;
}

.overview :deep(h3) {
  font-size: 13px;
}

.range {
  display: flex;
  gap: 12px;
  font-size: 12.5px;
}

.range div {
  display: flex;
  gap: 6px;
}

.range dt,
.rows dt {
  color: var(--muted);
}

dd {
  margin: 0;
}

.about {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr));
  gap: 16px 28px;
  padding: 12px;
}

.description p {
  max-height: 110px;
  margin-top: 6px;
  overflow-y: auto;
  color: var(--muted);
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.description img {
  max-width: 100%;
  max-height: 80px;
  margin-top: 6px;
}

.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 20px;
}

.hint {
  padding: 12px;
  border-top: 1px solid var(--line);
}

.rows {
  margin-top: 6px;
  font-size: 13px;
}

.rows div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
}

.rows div + div {
  border-top: 1px solid var(--line);
}

.rows dt {
  flex: none;
}

.rows dd {
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: right;
}

.to {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  text-align: right;
}

.to svg {
  flex: none;
  color: var(--faint);
}

.to:hover,
.to:hover svg {
  color: var(--ember-hover);
}

/* Two beside each other. */
@container (max-width: 1080px) {
  .now {
    grid-template-columns: minmax(0, 1fr);
  }

  .now > .card {
    contain: none;
    border-top: 1px solid var(--line);
    border-left: 0;
  }

  .now > .card :deep(.list) {
    max-height: 260px;
  }

  .cards {
    flex: none;
    grid-auto-flow: row;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1px;
    background: var(--line);
  }

  .cards > .card {
    contain: none;
    height: 320px;
    border-left: 0;
    background: var(--bg);
  }

  /* The odd one out takes the whole row. */
  .cards > .card:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
}

@container (max-width: 620px) {
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }

  .tiles {
    grid-template-columns: 1fr 1fr;
  }

  .tile {
    padding-block: 7px 8px;
  }

  .tile:nth-child(odd) {
    border-left: 0;
  }

  .tile:last-child {
    grid-column: 1 / -1;
  }

  /* Only the last one touches the chart. */
  .tile:nth-child(-n + 4) {
    border-bottom-color: var(--line);
  }

  .detail-head {
    margin-bottom: 16px;
  }

  /* As tall as they need, so a finger isn't caught in an empty one. */
  .cards > .card {
    height: auto;
    max-height: 340px;
  }
}

@media (max-width: 800px) {
  .tile {
    padding-inline: 14px;
  }
}
</style>
