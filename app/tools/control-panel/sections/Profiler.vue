<script setup lang="ts">
import { Circle, Square } from '@lucide/vue'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import SortHead from '../../../lib/SortHead.vue'
import { useSort } from '../../../lib/sort'
import { deleteRecording, loadRecording, profilerState, recordings as fetchRecordings, toggleProfiler, type ProfileFlags, type ProfilerState, type Recording } from '../../server/calls'
import { desktopApp } from '../../map-editor/model/desktop'
import { nameOf } from '../../server/servers'
import { ask } from '../ask'
import { bytes, date, duration } from '../format'
import { PROFILER_PAGE, handOver } from '../hand-over'
import { usePanel, usePoll } from '../panel'
import { change, messageOf, toast } from '../toasts'
import Notice from '../ui/Notice.vue'

const FLAGS: Record<keyof ProfileFlags, [label: string, text: string]> = {
  Timings: ['Time', 'How long each method takes'],
  Calls: ['Calls', 'How often each method runs'],
  CallMemory: ['Memory of methods', 'What each method allocates'],
  AdvancedMemory: ['Memory by type', 'Which classes are made, and how many'],
  GCEvents: ['Garbage collections', 'When memory is cleaned up, and for how long'],
  StackWalkAllocations: ['Memory of game code', 'Finds who asked for memory by walking the call stack. Slower'],
}

const { entry, session, can } = usePanel()
const state = shallowRef<ProfilerState | null>(null)
const recordings = shallowRef<Recording[] | null>(null)
const sort = useSort<Recording, 'name' | 'time' | 'duration' | 'size'>({
  name: { label: 'Name', value: (x) => x.name },
  time: { label: 'Recorded', value: (x) => x.time, isDown: true },
  duration: { label: 'Length', value: (x) => (x.isValid ? x.duration : null), isDown: true },
  size: { label: 'Size', value: (x) => x.size, isDown: true },
})
const problem = ref('')
const isBusy = ref(false)
const opening = ref('')
const flags = computed(() => entry.saved.ProfileFlags)
const canEdit = computed(() => can('profiler_edit'))

/** Counts between the answers of the server. */
const seconds = ref(0)
const timer = setInterval(() => state.value?.isRecording && seconds.value++, 1000)
onUnmounted(() => clearInterval(timer))

async function refreshState() {
  state.value = await profilerState(session.link)
  seconds.value = Math.floor(state.value.duration)
  return state.value
}
const refreshRecordings = async () => (recordings.value = await fetchRecordings(session.link))

usePoll(async () => {
  try {
    const wasRecording = state.value?.isRecording
    const { isRecording } = await refreshState()
    if (!recordings.value || (wasRecording && !isRecording)) await refreshRecordings()
    problem.value = ''
  } catch (error) {
    problem.value = messageOf(error)
  }
}, () => (state.value?.isRecording ? 3000 : 8000))

async function toggle(isCancel: boolean) {
  const wasRecording = state.value!.isRecording
  const known = recordings.value?.length ?? 0
  isBusy.value = true
  await change({
    write: () => toggleProfiler(session.link, isCancel, flags.value),
    check: async () => {
      if ((await refreshState()).isRecording === wasRecording) return false
      return !wasRecording || isCancel || (await refreshRecordings()).length > known
    },
    done: !wasRecording ? 'Recording' : isCancel ? 'The recording was thrown away' : 'The recording is saved',
    failed: wasRecording ? 'The recording didn’t show up in the list.' : 'The profiler didn’t start.',
  })
  isBusy.value = false
}

/** Tracking begins and ends when a plugin loads. */
async function track(isTracked: boolean) {
  const answer = await ask({
    title: isTracked ? 'Track all plugins?' : 'Stop tracking plugins?',
    text: 'Carbon reloads every plugin for this, which can take a moment. Pick a quiet time.',
    confirm: isTracked ? 'Track and reload' : 'Stop and reload',
  })
  if (answer === null) return
  try {
    session.run(`c.profiler.${isTracked ? 'track' : 'untrack'} plugin *`)
    session.run('c.reload *')
    toast('good', isTracked ? 'Reloading the plugins. Record once they’re back.' : 'Reloading the plugins without tracking')
  } catch (error) {
    toast('bad', messageOf(error))
  }
}

async function openRecording(recording: Recording) {
  opening.value = recording.path
  try {
    const { name, bytes: file } = await loadRecording(session.link, recording.path)
    await handOver(`${name} on ${nameOf(entry)}`, file)
    // The browser can refuse a new tab when loading took longer than its patience for a click.
    // In the app it is a window of its own, which always opens.
    if (!window.open(PROFILER_PAGE, '_blank') && !desktopApp()) toast('good', `${recording.name} is ready`, { label: 'Open it', run: () => void window.open(PROFILER_PAGE, '_blank') })
  } catch (error) {
    toast('bad', `Couldn’t open ${recording.name}. ${messageOf(error)}`)
  } finally {
    opening.value = ''
  }
}

async function drop(recording: Recording) {
  const answer = await ask({ title: `Delete ${recording.name}?`, text: 'The file is deleted from the server for good.', confirm: 'Delete', isDangerous: true })
  if (answer === null) return
  await change({
    write: () => deleteRecording(session.link, recording.path),
    check: async () => !(await refreshRecordings()).some((x) => x.path === recording.path),
    done: `${recording.name} is deleted`,
    failed: `${recording.name} is still there.`,
  })
}
</script>

<template>
  <div class="scroll profiler">
    <Notice v-if="problem && !state" title="The profiler didn’t answer" :text="problem" />
    <Notice v-else-if="!state" title="Loading" is-loading />
    <template v-else>
      <section class="block" aria-labelledby="record">
        <h3 id="record">Record what the server is doing</h3>
        <p v-if="state.hasCrashed" class="warning">The profiler crashed on this server and stays off until you restart it.</p>
        <template v-else>
          <div class="controls">
            <template v-if="!canEdit"><span class="muted">Your account can’t start recordings.</span></template>
            <button v-else-if="!state.isRecording" type="button" class="button primary" :disabled="isBusy" @click="toggle(false)"><Circle :size="14" fill="currentColor" />Start recording</button>
            <template v-else>
              <button type="button" class="button primary" :disabled="isBusy" @click="toggle(false)"><Square :size="13" fill="currentColor" />Stop and save</button>
              <button type="button" class="button quiet" :disabled="isBusy" @click="toggle(true)">Throw away</button>
            </template>
            <span v-if="state.isRecording" class="time numbers" role="timer">Recording for {{ duration(seconds) }}</span>
          </div>
          <p class="small-text">Half a minute while the lag happens is enough. The server runs slower meanwhile.</p>
          <div class="tracking">
            <p>Carbon only measures plugins it tracks, and tracks none until you say so. Without it a recording has no times.</p>
            <div v-if="canEdit && can('console_input')" class="controls">
              <button type="button" class="button small" :disabled="state.isRecording" @click="track(true)">Track all plugins</button>
              <button type="button" class="button small quiet" :disabled="state.isRecording" @click="track(false)">Stop tracking</button>
            </div>
            <p v-else>Someone who can run commands has to type <code>c.profiler.track plugin *</code> and then <code>c.reload *</code>.</p>
          </div>
          <fieldset v-if="canEdit" :disabled="state.isRecording">
            <legend>What to record</legend>
            <label v-for="([label, text], key) in FLAGS" :key="key" class="check"
              ><input v-model="flags[key]" type="checkbox" /><span
                >{{ label }}<small>{{ text }}</small></span
              ></label
            >
          </fieldset>
        </template>
      </section>

      <section aria-labelledby="saved">
        <h3 id="saved" class="group-title">Recordings</h3>
        <p v-if="!recordings" class="empty muted" role="status">Loading</p>
        <p v-else-if="recordings.length === 0" class="empty muted">None yet. They show up here once you stop one.</p>
        <template v-else>
          <div v-if="recordings.length > 1" class="list-head loose" role="group" aria-label="Order by">
            <SortHead v-for="(_, key) in sort.columns" :key="key" :sort="sort" :by="key" is-plain />
          </div>
          <ul>
            <li v-for="recording in sort.apply(recordings)" :key="recording.path">
              <span class="what">
                <b>{{ recording.name }}</b>
                <small class="numbers">{{ date(recording.time) }}, {{ recording.isValid ? `${duration(recording.duration)} long, ` : '' }}{{ bytes(recording.size) }}</small>
                <span v-if="!recording.isValid" class="tag warn">Made by another version</span>
                <span v-if="recording.isCompared" class="tag">Comparison</span>
              </span>
              <button v-if="can('profiler_load')" type="button" class="button small" :disabled="!recording.isValid || opening !== ''" @click="openRecording(recording)">{{ opening === recording.path ? 'Loading' : 'Open' }}</button>
              <button v-if="canEdit" type="button" class="button small quiet danger" :aria-label="`Delete ${recording.name}`" @click="drop(recording)">Delete</button>
            </li>
          </ul>
        </template>
      </section>
    </template>
  </div>
</template>

<style scoped>
.profiler {
  height: 100%;
}

.tracking {
  max-width: 560px;
  margin: 10px 0 12px;
  padding-left: 10px;
  border-left: 2px solid var(--ember-line);
}

.tracking .controls {
  margin-top: 7px;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}

.time {
  margin-left: 6px;
  color: var(--ember);
  font-weight: 560;
}

.small-text {
  max-width: 68ch;
  margin-top: 4px;
}

.warning {
  color: var(--warn);
}

fieldset {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 8px 16px;
  margin: 12px 0 0;
  padding: 0;
  border: 0;
}

fieldset:disabled {
  opacity: 0.55;
}

legend {
  padding: 0;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
}

small {
  display: block;
  color: var(--muted);
  font-size: 12.5px;
}

.group-title {
  margin: 0;
  padding: 12px 12px 6px;
}

.empty {
  padding: 4px 12px 16px;
}

ul {
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--line);
}

.what {
  flex: 1;
  min-width: 0;
}

b {
  font-weight: 560;
  overflow-wrap: anywhere;
}

@media (max-width: 700px) {
  .group-title,
  .empty,
  li {
    padding-inline: 14px;
  }
}
</style>
