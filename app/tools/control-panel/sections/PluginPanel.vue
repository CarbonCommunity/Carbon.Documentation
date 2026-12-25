<script setup lang="ts">
import { FileCode, Settings2 } from '@lucide/vue'
import { computed, onMounted, ref, shallowRef } from 'vue'
import CopyButton from '../../../content/CopyButton.vue'
import { pluginDetails, type Plugin, type PluginDetails, type PluginHook } from '../../server/calls'
import { bytes, duration, number, withoutExtension } from '../format'
import { usePanel, usePoll } from '../panel'
import { usePluginFiles } from '../plugin-files'
import { messageOf } from '../toasts'
import SidePanel from '../ui/SidePanel.vue'

const props = defineProps<{ plugin: Plugin }>()
const emit = defineEmits<{ close: [] }>()
const panel = usePanel()
const { session, can, open } = panel
const { canOpen, openSource, findConfig } = usePluginFiles(panel)

const file = withoutExtension(props.plugin.file)
const config = ref<string | null>(null)
onMounted(async () => {
  // Without a config, or without an answer, there is just no button for it.
  if (canOpen()) config.value = await findConfig(file).catch(() => null)
})

const SORTS = {
  time: 'Time',
  fires: 'Calls',
  memory: 'Memory',
} as const

const data = shallowRef<PluginDetails | null>(null)
const problem = ref('')
const sort = ref<keyof typeof SORTS>('time')

usePoll(async () => {
  try {
    data.value = await pluginDetails(session.link, props.plugin.name)
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}, 4000)

const hooks = computed(() => [...(data.value?.hooks ?? [])].sort((a, b) => b[sort.value] - a[sort.value]))
const milliseconds = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value.toFixed(value < 10 ? 2 : 0)} ms`)
const show = (hook: PluginHook) => ({ time: milliseconds(hook.time), fires: number(hook.fires), memory: bytes(hook.memory) })
</script>

<template>
  <SidePanel :title="plugin.name" @close="emit('close')">
    <p v-if="plugin.description" class="about">{{ plugin.description }}</p>
    <div v-if="canOpen()" class="files">
      <button type="button" class="button small" @click="openSource(file)"><FileCode :size="14" />Open file</button>
      <button v-if="config" type="button" class="button small" @click="open('files', config)"><Settings2 :size="14" />Open config</button>
    </div>
    <dl class="facts numbers">
      <dt>File</dt>
      <dd>{{ plugin.file }}</dd>
      <dt>Version</dt>
      <dd>{{ plugin.version }}</dd>
      <template v-if="plugin.author">
        <dt>Author</dt>
        <dd>{{ plugin.author }}</dd>
      </template>
      <template v-if="data">
        <dt>Loaded for</dt>
        <dd>{{ duration(data.uptime) }}</dd>
        <dt>Compiled in</dt>
        <dd>{{ number(data.compileTime) }} ms</dd>
        <dt>Memory made</dt>
        <dd>{{ bytes(data.memory) }}</dd>
      </template>
    </dl>
    <p v-if="problem && !data" class="muted state">{{ problem }}</p>
    <p v-else-if="!data" class="muted state" role="status">Loading the details</p>

    <template v-else>
      <section v-if="data.permissions.length">
        <h3>Permissions</h3>
        <ul>
          <li v-for="permission in data.permissions" :key="permission" class="mono">{{ permission }}<CopyButton :text="permission" /></li>
        </ul>
        <button v-if="can('permissions_view')" type="button" class="link small" @click="open('permissions')">Give them to a group</button>
      </section>

      <section>
        <div class="heading">
          <h3>Hooks</h3>
          <div v-if="hooks.length > 1" class="segments" role="group" aria-label="Order hooks by">
            <button v-for="(label, key) in SORTS" :key="key" type="button" :aria-pressed="sort === key" @click="sort = key">{{ label }}</button>
          </div>
        </div>
        <p v-if="hooks.length === 0" class="muted">It hasn’t been called by a hook yet.</p>
        <table v-else>
          <thead>
            <tr>
              <th>Hook</th>
              <th v-for="(label, key) in SORTS" :key="key">{{ label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="hook in hooks" :key="hook.id">
              <td>
                <a class="link" :href="`/references/hooks/?hook=${hook.name}`" target="_blank">{{ hook.name }}</a>
                <small v-if="hook.lagSpikes" class="spikes">{{ number(hook.lagSpikes) }} lag spikes</small>
              </td>
              <td v-for="(value, key) in show(hook)" :key="key" class="numbers">{{ value }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="hooks.length" class="small-text">Totals since the plugin was loaded.</p>
      </section>
    </template>
  </SidePanel>
</template>

<style scoped>
.about {
  margin-top: 12px;
  color: var(--muted);
}

dl {
  margin-top: 12px;
}

.files {
  display: flex;
  gap: 6px;
  margin-top: 12px;
}

.state {
  margin-top: 12px;
}

section {
  margin-top: 16px;
}

h3 {
  font-size: 13px;
}

ul {
  margin-top: 4px;
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.small {
  font-size: 12.5px;
}

.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

table {
  width: 100%;
  margin: 7px 0;
  border-collapse: collapse;
  font-size: 12.5px;
}

th,
td {
  padding: 4px 0 4px 8px;
  border-bottom: 1px solid var(--line);
  text-align: right;
  white-space: nowrap;
}

th {
  color: var(--muted);
  font-weight: 540;
}

:is(th, td):first-child {
  padding-left: 0;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}

.spikes {
  display: block;
  color: var(--warn);
}
</style>
