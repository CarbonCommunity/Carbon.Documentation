<script lang="ts">
import { ref } from 'vue'

/** The number in the large chart. Stays while other sections are open. */
const picked = ref('players')
</script>

<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'
import { computed } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import ServerMap from '../ServerMap.vue'
import { bytes, duration, number } from '../format'
import { useNow } from '../now'
import { usePanel } from '../panel'
import { isPhone } from '../phone'
import type { Sample } from '../session'
import Booting from '../ui/Booting.vue'
import LiveChart from '../ui/LiveChart.vue'
import Notice from '../ui/Notice.vue'
import RustText from '../ui/RustText.vue'
import Sparkline from '../ui/Sparkline.vue'

const { session, can, open, entry } = usePanel()
const now = useNow()
const info = computed(() => session.data.info)
const megabytes = (value: number) => bytes(value * 1024 * 1024)
const perSecond = (value: number) => `${bytes(value)}/s`

/** The host writes line breaks as \n in server.description. */
const description = computed(() => session.data.description.replaceAll('\\n', '\n').trim())
const hasMap = computed(() => can('map_view'))
/** "Carbon Minimal 3.0.0/linux/…" to "Minimal 3.0.0". */
const carbon = computed(() => session.data.carbon.split('/')[0].replace(/^Carbon /, ''))
const isBooting = computed(() => session.isBooting)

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
    { id: 'players', label: 'Players', note: `of ${number(x.maxPlayers)}`, value: x.players, of: (s) => s.players, format: number, max: x.maxPlayers, isWhole: true, color: 'var(--ember)' },
    { id: 'fps', label: 'Server FPS', value: x.framerate, of: (s) => s.framerate, format: number, max: 60, isWhole: true, color: 'var(--good)' },
    { id: 'memory', label: 'Memory', value: x.memory * 1024 * 1024, of: (s) => s.memory * 1024 * 1024, format: bytes, unit: 1024, color: 'var(--info)' },
    { id: 'sent', label: 'Sent to players', value: x.networkOut, of: (s) => s.networkOut, format: perSecond, unit: 1024, max: 1024, color: 'var(--warn)' },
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
        { name: 'Map made', value: x.saveCreated },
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
  <div class="scroll overview" :class="{ mapped: hasMap }">
    <Notice v-if="!info" title="Loading the server’s numbers" is-loading />
    <template v-else>
      <div class="main">
        <section v-if="description && !isBooting" class="block about">
          <img v-if="session.data.headerImage.startsWith('https://')" :src="session.data.headerImage" alt="" referrerpolicy="no-referrer" />
          <p><RustText :text="description" /></p>
        </section>
        <p v-if="info.isRestarting" class="block restart" role="status">The server is counting down to a restart.</p>
        <section :class="{ blurred: isBooting }" :inert="isBooting" aria-label="Live numbers">
          <div class="tiles numbers">
            <button v-for="x in metrics" :key="x.id" type="button" class="tile" :style="{ '--line-color': x.color }" :aria-pressed="x.id === metric.id" @click="picked = x.id">
              <span class="label">{{ x.label }}</span>
              <span class="value"
                ><strong>{{ x.format(x.value) }}</strong> <small v-if="x.note">{{ x.note }}</small></span
              >
              <Sparkline :values="session.samples.map(x.of)" :max="x.max" />
            </button>
          </div>
          <div class="block detail" :style="{ '--line-color': metric.color }">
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
        <section class="block" aria-label="About the server">
          <div class="groups">
            <div v-for="group in groups" :key="group.title">
              <h3>{{ group.title }}</h3>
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
          </div>
          <div v-if="!isBooting" class="foot small-text">
            <span class="numbers">Updated {{ duration(Math.max(0, Math.round((now - session.data.infoAt) / 1000))) }} ago</span>
            <CopyButton :text="asText" label="Copy these details" />
          </div>
        </section>
        <p v-if="!entry.saved.Bridge" class="block muted">
          WebRCON gives you the console, chat and players. For the rest, turn on Carbon’s web panel on the server and switch to Bridge in <button type="button" class="link" @click="open('settings')">Settings</button>.
        </p>
      </div>
      <section v-if="hasMap" class="map" aria-label="Map">
        <Booting v-if="isBooting" section="map" />
        <ServerMap v-else :key="String(isPhone)" :is-preview="isPhone" />
        <!-- A map that moves would catch the finger that scrolls past it. -->
        <button v-if="isPhone && !isBooting" type="button" class="to-map" @click="open('map')"><span class="button small">Open the map<ArrowRight :size="15" /></span></button>
      </section>
    </template>
  </div>
</template>

<style scoped>
.overview {
  height: 100%;
}

.mapped {
  display: grid;
  grid-template-columns: minmax(380px, 1fr) minmax(0, 1.15fr);
}

.mapped > .main {
  min-height: 0;
  overflow-y: auto;
}

.map {
  position: relative;
  min-height: 0;
  border-left: 1px solid var(--line);
}

.to-map {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  padding: 12px;
}

.to-map:focus-visible {
  outline-offset: -2px;
}

.blurred {
  filter: blur(5px);
  opacity: 0.6;
  user-select: none;
}

.about {
  color: var(--muted);
  white-space: pre-line;
}

.about img {
  max-height: 140px;
  margin-bottom: 12px;
  border-radius: var(--radius);
}

.restart {
  color: var(--warn);
}

.main {
  container-type: inline-size;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.tile {
  display: grid;
  align-content: start;
  gap: 4px;
  min-width: 0;
  padding: 14px 20px 16px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.tile + .tile {
  border-left: 1px solid var(--line);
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
  font-size: 13.5px;
}

.value {
  white-space: nowrap;
}

.value strong {
  font-size: 22px;
  font-weight: 620;
  line-height: 1.3;
}

.value small {
  color: var(--muted);
  font-size: 13.5px;
}

.tile svg {
  margin-top: 4px;
}

.detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 20px;
  margin-bottom: 34px;
}

h3 {
  font-size: 15px;
}

.range {
  display: flex;
  gap: 18px;
  font-size: 13.5px;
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

.groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
  gap: 24px 36px;
}

.rows {
  margin-top: 8px;
  font-size: 14px;
}

.rows div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 6px 0;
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

.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
}

@container (max-width: 620px) {
  .tiles {
    grid-template-columns: 1fr 1fr;
  }

  .tile {
    padding-block: 10px 12px;
  }

  .tile:nth-child(3) {
    border-left: 0;
  }

  /* Only the lower ones touch the chart. */
  .tile:nth-child(-n + 2) {
    border-bottom-color: var(--line);
  }

  .detail-head {
    margin-bottom: 24px;
  }
}

@media (max-width: 1000px) {
  .mapped {
    display: block;
  }

  .mapped > .main {
    overflow: visible;
  }

  .map {
    height: min(100vw, 560px);
    border-left: 0;
  }
}

@media (max-width: 800px) {
  .tile {
    padding-inline: 14px;
  }
}
</style>
