<script setup lang="ts">
import { X } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import CopyButton from '../../content/CopyButton.vue'
import { CONTINENTS, TAGS, type Server } from './servers'

const props = defineProps<{ server: Server; country: string }>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
const command = computed(() => `client.connect ${props.server.address}`)
const started = computed(() => (props.server.started ? new Date(props.server.started * 1000).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }) : 'Not given'))
const named = (group: 'wipe' | 'type') => props.server.tags.filter((tag) => TAGS[tag].group === group).map((tag) => TAGS[tag].name)

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" aria-labelledby="server-name" @close="emit('close')" @click.self="dialog?.close()">
    <div class="inner">
      <header>
        <h2 id="server-name">{{ server.name }}</h2>
        <button type="button" class="close" aria-label="Close" @click="dialog?.close()"><X :size="20" /></button>
      </header>

      <p class="how">Press F1 in Rust and enter:</p>
      <div class="command">
        <code>{{ command }}</code
        ><CopyButton :text="command" />
      </div>

      <dl>
        <div>
          <dt>Players</dt>
          <dd>{{ server.players.toLocaleString('en') }} of {{ server.maxPlayers.toLocaleString('en') }}<template v-if="server.queued">, {{ server.queued }} waiting</template></dd>
        </div>
        <div>
          <dt>Runs</dt>
          <dd>{{ server.framework === 'carbon' ? 'Carbon' : server.framework === 'oxide' ? 'Oxide' : 'No modding framework listed' }}</dd>
        </div>
        <div>
          <dt>Place</dt>
          <dd>{{ country }}, {{ CONTINENTS[server.continent] ?? server.continent }}</dd>
        </div>
        <div>
          <dt>Map</dt>
          <dd>{{ server.map || 'Not given' }}</dd>
        </div>
        <div>
          <dt>Map started</dt>
          <dd>{{ started }}</dd>
        </div>
        <div v-if="named('wipe').length">
          <dt>Wipes</dt>
          <dd>{{ named('wipe').join(', ') }}</dd>
        </div>
        <div v-if="named('type').length">
          <dt>Listed as</dt>
          <dd>{{ named('type').join(', ') }}</dd>
        </div>
        <div v-if="server.teamSize">
          <dt>Largest team</dt>
          <dd>{{ server.teamSize === 1 ? 'Solo' : `${server.teamSize} players` }}</dd>
        </div>
        <div>
          <dt>Rust version</dt>
          <dd>{{ server.rust || 'Not given' }}</dd>
        </div>
        <div v-if="server.otherTags.length">
          <dt>Other tags</dt>
          <dd>{{ server.otherTags.join(', ') }}</dd>
        </div>
      </dl>

      <details>
        <summary>Tags as the server sends them</summary>
        <code class="raw">{{ server.rawTags }}</code>
      </details>
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100dvh - 48px);
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--surface);
  color: var(--text);
}

dialog::backdrop {
  background: rgb(15 14 14 / 0.75);
}

.inner {
  padding: 22px 24px 26px;
}

header {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  justify-content: space-between;
}

header h2 {
  margin: 0;
  font-size: 21px;
  overflow-wrap: anywhere;
}

.close {
  display: grid;
  flex: none;
  width: 36px;
  height: 36px;
  margin: -6px -8px 0 0;
  place-items: center;
  border-radius: var(--radius);
  color: var(--muted);
}

.close:hover {
  background: var(--raised);
  color: var(--text);
}

.how {
  margin: 18px 0 0;
  color: var(--muted);
  font-size: 14.5px;
}

.command {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding: 6px 6px 6px 14px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--bg-sunken);
}

.command code {
  padding: 0;
  background: none;
  font-size: 14px;
  overflow-wrap: anywhere;
}

dl {
  margin: 20px 0 0;
}

dl div {
  display: grid;
  grid-template-columns: 116px minmax(0, 1fr);
  gap: 16px;
  padding: 7px 0;
  border-top: 1px solid var(--line);
  font-size: 15px;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}

details {
  padding-top: 14px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 14px;
}

summary {
  cursor: pointer;
}

.raw {
  display: block;
  margin-top: 10px;
  overflow-wrap: anywhere;
}
</style>
