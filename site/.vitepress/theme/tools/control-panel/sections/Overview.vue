<script setup lang="ts">
import { computed } from 'vue'
import ServerMap from '../ServerMap.vue'
import { bytes, duration, number } from '../format'
import { useNow, usePanel } from '../panel'
import Booting from '../ui/Booting.vue'
import LiveChart from '../ui/LiveChart.vue'
import Notice from '../ui/Notice.vue'
import RustText from '../ui/RustText.vue'

const { session, can, open, entry } = usePanel()
const now = useNow()
const info = computed(() => session.data.info)
const samples = computed(() => [...session.samples])
const megabytes = (value: number) => bytes(value * 1024 * 1024)
const perSecond = (value: number) => `${bytes(value)}/s`

/** The host writes line breaks as \n in server.description. */
const description = computed(() => session.data.description.replaceAll('\\n', '\n').trim())
const hasMap = computed(() => can('map_view'))
/** "Carbon Minimal 3.0.0/linux/…" to "Minimal 3.0.0". */
const carbon = computed(() => session.data.carbon.split('/')[0].replace(/^Carbon /, ''))
const isBooting = computed(() => session.isBooting)

const facts = computed(() => {
  const x = info.value
  if (!x) return []
  // Only Carbon's version is known this early. The rest stands in for what comes, and is blurred.
  if (isBooting.value) return ['Waiting to join', 'Reserved slots', 'Uptime', 'In-game time', 'World', 'Map made', 'Entities', 'Memory of the machine', 'Garbage collections', 'Carbon', 'Rust protocol'].map((name, i) => [name, name === 'Carbon' ? carbon.value || 'Unknown' : '0'.repeat(4 + ((i * 5) % 7))])
  return [
    ['Waiting to join', x.queued + x.joining === 0 ? 'Nobody' : `${number(x.queued)} in the queue, ${number(x.joining)} joining`],
    ['Reserved slots', x.reservedSlots ? number(x.reservedSlots) : 'None'],
    ['Uptime', duration(x.uptime)],
    ['In-game time', x.gameTime],
    ['World', x.map],
    ['Map made', x.saveCreated],
    ['Entities', number(x.entities)],
    ['Memory of the machine', megabytes(x.memorySystem)],
    ['Garbage collections', number(x.collections)],
    ['Carbon', carbon.value || 'Unknown'],
    ['Rust protocol', x.protocol],
  ]
})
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
        <section class="charts" :class="{ blurred: isBooting }" :inert="isBooting" aria-label="Live numbers">
          <LiveChart label="Players" :samples="samples" :of="(x) => x.players" :format="number" :max="info.maxPlayers" />
          <LiveChart label="Frames per second" :samples="samples" :of="(x) => x.framerate" :format="number" :max="60" color="var(--good)" />
          <LiveChart label="Memory" :samples="samples" :of="(x) => x.memory" :format="megabytes" color="var(--info)" />
          <LiveChart label="Sent to players" :samples="samples" :of="(x) => x.networkOut" :format="perSecond" color="var(--warn)" />
        </section>
        <section class="block">
          <h3>Server</h3>
          <dl class="facts numbers">
            <template v-for="[name, value] in facts" :key="name">
              <dt>{{ name }}</dt>
              <dd v-if="isBooting && name !== 'Carbon'"><span class="blurred" aria-hidden="true">{{ value }}</span></dd>
              <dd v-else>{{ value }}</dd>
            </template>
          </dl>
          <p v-if="!isBooting" class="small-text updated">Updated {{ duration(Math.max(0, Math.round((now - session.data.infoAt) / 1000))) }} ago</p>
        </section>
        <p v-if="!entry.saved.Bridge" class="block muted">
          WebRCON gives you the console, chat and players. For the rest, turn on Carbon’s web panel on the server and switch to Bridge in <button type="button" class="link" @click="open('settings')">Settings</button>.
        </p>
      </div>
      <section v-if="hasMap" class="map" aria-label="Map">
        <Booting v-if="isBooting" section="map" />
        <ServerMap v-else />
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
  min-height: 0;
  border-left: 1px solid var(--line);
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

.charts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 24px 32px;
  padding: 20px;
  border-bottom: 1px solid var(--line);
}

.updated {
  margin-top: 14px;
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

@media (max-width: 700px) {
  .charts {
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    padding-inline: 14px;
  }
}
</style>
