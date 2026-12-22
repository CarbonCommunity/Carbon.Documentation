<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { prefs } from '../lib/prefs'

/** A plugin from save to unload. Pick a moment to see what runs then and what already works. */
interface Moment {
  name: string
  code?: string
  when: string
  whenVanilla?: string
  safe: string
  wait?: string
  oxide?: boolean
}

const moments: Moment[] = [
  {
    name: 'Compile',
    when: 'You saved the file. Carbon unloads the old version, then compiles the new one.',
    safe: 'Nothing of yours runs yet. If it fails, the console shows the error and the plugin is off until you fix it.',
  },
  {
    name: 'Constructor',
    when: 'Your class is created and its fields get their values.',
    safe: 'Plain values, such as new lists and dictionaries.',
    wait: 'Everything else. Leave the constructor out and use Init.',
  },
  {
    name: 'Config and messages',
    code: 'LoadConfig()\nLoadDefaultMessages()',
    when: 'Your settings file is read, or written if there is none. Then your texts are registered.',
    safe: 'Config and lang.',
    wait: 'Other plugins and the game world.',
    oxide: true,
  },
  {
    name: 'Init',
    code: 'private void Init()',
    when: 'Fields marked [PluginReference] are filled and your hooks are switched on.',
    safe: 'Register permissions, read data files, unsubscribe hooks you do not need yet.',
    wait: 'Players and entities. When the server is starting there is no map yet.',
  },
  {
    name: 'Loaded',
    code: 'private void Loaded()',
    when: 'Straight after Init of the same plugin.',
    safe: 'The same as Init. Most plugins need only one of the two.',
    wait: 'Players and entities. Your attribute commands are registered after this.',
  },
  {
    name: 'Server ready',
    code: 'private void OnServerInitialized(bool initial)',
    when: 'Right away if the server is running. During a server start, once the map is up. initial is true only then.',
    safe: 'Everything: players, entities, timers, other plugins, commands.',
  },
  {
    name: 'Running',
    code: 'private void OnYourHooks()',
    when: 'Hooks, commands and timers call your methods, all on the main thread.',
    safe: 'Everything, as long as it is quick. The server waits for you to finish.',
  },
  {
    name: 'Unload',
    code: 'private void Unload()',
    when: 'The plugin is reloaded or removed, or the server stops.',
    whenVanilla: 'The plugin is reloaded or removed. For a stopping server, override OnAsyncServerShutdown.',
    safe: 'Save data, close interfaces on every player, remove entities you spawned.',
    wait: 'New timers. They would be gone a moment later.',
  },
  {
    name: 'Cleanup by Carbon',
    when: 'After your Unload.',
    safe: 'Commands, hooks, Harmony patches made with [AutoPatch] and coroutines on persistence are removed for you.',
  },
]

const shown = computed(() => moments.filter((moment) => !moment.oxide || prefs.edition !== 'vanilla'))
const picked = ref('Server ready')
const index = computed(() => Math.max(0, shown.value.findIndex((moment) => moment.name === picked.value)))
const current = computed(() => shown.value[index.value])
const list = useTemplateRef('list')

function move(to: number) {
  const next = Math.min(Math.max(to, 0), shown.value.length - 1)
  picked.value = shown.value[next].name
  list.value?.querySelectorAll('button')[next]?.focus()
}
</script>

<template>
  <div class="timeline">
    <div
      ref="list"
      class="moments"
      role="tablist"
      aria-orientation="vertical"
      aria-label="Moments in the life of a plugin, in order"
      @keydown.down.prevent="move(index + 1)"
      @keydown.up.prevent="move(index - 1)"
      @keydown.home.prevent="move(0)"
      @keydown.end.prevent="move(shown.length - 1)"
    >
      <button
        v-for="(moment, at) in shown"
        :id="`moment-${at}`"
        :key="moment.name"
        type="button"
        role="tab"
        :class="{ passed: at < index }"
        :aria-selected="at === index"
        :tabindex="at === index ? 0 : -1"
        aria-controls="moment-detail"
        @click="picked = moment.name"
      >
        {{ moment.name }}
      </button>
    </div>
    <div id="moment-detail" class="detail" role="tabpanel" :aria-labelledby="`moment-${index}`">
      <pre v-if="current.code"><code>{{ current.code }}</code></pre>
      <p>{{ (prefs.edition === 'vanilla' && current.whenVanilla) || current.when }}</p>
      <dl>
        <dt class="good">Works here</dt>
        <dd>{{ current.safe }}</dd>
        <template v-if="current.wait">
          <dt class="bad">Too early or too late for</dt>
          <dd>{{ current.wait }}</dd>
        </template>
      </dl>
    </div>
  </div>
</template>

<style scoped>
.timeline {
  display: grid;
  grid-template-columns: 210px 1fr;
  margin-top: 24px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--panel);
  box-shadow: var(--lift);
  overflow: hidden;
}

.moments {
  display: grid;
  padding: 10px 0;
  border-right: 1px solid var(--line);
  background: var(--bg-sunken);
}

button {
  position: relative;
  padding: 8px 16px 8px 40px;
  color: var(--muted);
  font-size: 15px;
  text-align: left;
}

button::before,
button::after {
  position: absolute;
  left: 20px;
  content: '';
}

/* The line between the dots. */
button::before {
  top: 0;
  bottom: 0;
  width: 1px;
  margin-left: 4px;
  background: var(--line-strong);
}

button:first-child::before {
  top: 50%;
}

button:last-child::before {
  bottom: 50%;
}

button::after {
  top: 50%;
  width: 9px;
  height: 9px;
  margin-top: -4.5px;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  background: var(--bg-sunken);
  transition: background 0.15s;
}

button:hover {
  color: var(--text);
}

button.passed::after {
  background: var(--line-strong);
}

button[aria-selected='true'] {
  background: var(--surface);
  color: var(--text);
  font-weight: 600;
}

button[aria-selected='true']::after {
  border-color: var(--ember);
  background: var(--ember);
}

button:focus-visible {
  outline-offset: -2px;
}

.detail {
  min-height: 330px;
  padding: 20px 24px;
}

pre {
  margin-bottom: 16px;
  overflow-x: auto;
  color: #ffbf85;
  font-size: 13.5px;
  line-height: 1.7;
}

.detail p,
.detail dl {
  margin-top: 0;
}

.detail dl {
  margin-top: 20px;
}

dt {
  font-size: 14px;
  font-weight: 600;
}

dt.good {
  color: var(--good);
}

dt.bad {
  color: var(--warn);
}

dd {
  margin: 2px 0 14px;
}

@media (max-width: 640px) {
  .timeline {
    grid-template-columns: minmax(0, 1fr);
  }

  .moments {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }

  .detail {
    min-height: 0;
  }
}
</style>
