<script setup lang="ts">
import { computed } from 'vue'
import ServerMap from '../ServerMap.vue'
import { bytes, duration, number } from '../format'
import { useNow, usePanel } from '../panel'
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
/** "Carbon Minimal 3.0.0/linux/…": the name and version before the first slash. */
const carbon = computed(() => session.data.carbon.split('/')[0])

const facts = computed(() => {
  const x = info.value
  if (!x) return []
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
        <section v-if="description" class="block about">
          <img v-if="session.data.headerImage.startsWith('https://')" :src="session.data.headerImage" alt="" referrerpolicy="no-referrer" />
          <p><RustText :text="description" /></p>
        </section>
        <p v-if="info.isRestarting" class="block restart" role="status">The server is counting down to a restart.</p>
        <section class="charts" aria-label="Live numbers">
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
              <dd>{{ value }}</dd>
            </template>
          </dl>
          <p class="small-text updated">Updated {{ duration(Math.max(0, Math.round((now - session.data.infoAt) / 1000))) }} ago</p>
        </section>
        <p v-if="!entry.saved.Bridge" class="block muted">
          RCON gives you the console, chat and players. For the rest, turn on Carbon’s panel on the server and switch to it in <button type="button" class="link" @click="open('settings')">Settings</button>.
        </p>
      </div>
      <section v-if="hasMap" class="map" aria-label="Map">
        <ServerMap />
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
