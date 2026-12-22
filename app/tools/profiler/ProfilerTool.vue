<script setup lang="ts">
import { Download, FileUp, GitCompare, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { CprfError, parseCprf, type Recording } from './cprf'
import { formatDuration } from './format'
import { openFile, takeHandover } from './handover'
import RecordingView from './RecordingView.vue'
import { sampleRecording } from './sample'

interface Opened {
  name: string
  recording: Recording
  isSample?: boolean
}

type Target = 'current' | 'earlier'

const current = shallowRef<Opened | null>(null)
const earlier = shallowRef<Opened | null>(null)
const problem = ref('')
const isReading = ref(false)
const isDragging = ref(false)
const over = ref<Target | null>(null)
const picker = ref<HTMLInputElement>()
const view = ref<InstanceType<typeof RecordingView>>()
let pickFor: Target = 'current'

const canCompare = computed(() => !!current.value && !current.value.recording.isDifference)

async function read(action: () => Promise<void>) {
  problem.value = ''
  isReading.value = true
  try {
    await action()
  } catch (error) {
    problem.value = error instanceof CprfError ? error.message : 'The file couldn’t be read. Try to open it again.'
  } finally {
    isReading.value = false
  }
}

function open(files: File[], target: Target) {
  if (!files.length) return
  return read(async () => {
    if (target === 'current' && files.length > 1) {
      const [first, second] = files.slice(0, 2).sort((a, b) => a.lastModified - b.lastModified)
      const [before, after] = [await openFile(first), await openFile(second)]
      if (before.recording.isDifference || after.recording.isDifference) throw new CprfError('not-a-recording', 'One of these already is a comparison. Open it on its own.')
      earlier.value = before
      current.value = after
      return
    }
    const file = await openFile(files[0])
    if (target === 'current') {
      current.value = file
      earlier.value = null
    } else {
      if (file.recording.isDifference) throw new CprfError('not-a-recording', 'This file already is a comparison. Pick a normal recording to compare with.')
      earlier.value = file
    }
  })
}

function pick(target: Target) {
  pickFor = target
  picker.value?.click()
}

function picked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  open(files, pickFor)
}

function openSample() {
  problem.value = ''
  current.value = { name: 'Sample recording', recording: sampleRecording(), isSample: true }
  earlier.value = null
}

function compareSample() {
  current.value = { name: 'Sample after a fix', recording: sampleRecording(true), isSample: true }
  earlier.value = { name: 'Sample recording', recording: sampleRecording(), isSample: true }
}

function close() {
  current.value = null
  earlier.value = null
  problem.value = ''
}

/* ---------- Dropping files anywhere on the page ---------- */

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files')

function dragOver(event: DragEvent) {
  if (!hasFiles(event)) return
  event.preventDefault()
  isDragging.value = true
  over.value = (event.target as Element).closest?.<HTMLElement>('[data-drop]')?.dataset.drop === 'earlier' ? 'earlier' : 'current'
}

function dragLeave(event: DragEvent) {
  if (!event.relatedTarget) isDragging.value = false
}

function drop(event: DragEvent) {
  if (!hasFiles(event)) return
  event.preventDefault()
  isDragging.value = false
  open([...(event.dataTransfer?.files ?? [])], canCompare.value ? (over.value ?? 'current') : 'current')
}

onMounted(async () => {
  addEventListener('dragover', dragOver)
  addEventListener('dragleave', dragLeave)
  addEventListener('drop', drop)

  const file = await takeHandover()
  if (file) await read(async () => void (current.value = { name: file.name, recording: await parseCprf(file.bytes) }))
})

onBeforeUnmount(() => {
  removeEventListener('dragover', dragOver)
  removeEventListener('dragleave', dragLeave)
  removeEventListener('drop', drop)
})
</script>

<template>
  <div class="profiler">
    <input ref="picker" type="file" accept=".cprf" hidden @change="picked" />

    <div v-if="!current" class="start">
      <p><strong>Drop a .cprf file here</strong><span>It stays in your browser. Nothing is uploaded.</span></p>
      <div class="actions">
        <button type="button" class="button primary" :disabled="isReading" @click="pick('current')"><FileUp :size="17" /> {{ isReading ? 'Reading the file' : 'Open a recording' }}</button>
        <button type="button" class="button" @click="openSample">Try a sample</button>
      </div>
    </div>

    <div v-else class="opened">
      <div class="files">
        <p>
          <strong>{{ current.name }}</strong> <span v-if="current.isSample" class="tag warn">Made-up numbers</span>
          <span class="length">{{ formatDuration(current.recording.duration) }}{{ current.recording.isDifference ? ' difference in length' : '' }}</span>
        </p>
        <p v-if="earlier" class="against">
          compared to {{ earlier.name }}, {{ formatDuration(earlier.recording.duration) }}
          <button type="button" aria-label="Stop comparing" title="Stop comparing" @click="earlier = null"><X :size="15" /></button>
        </p>
      </div>
      <div class="actions">
        <button v-if="canCompare && !earlier" type="button" class="button small" @click="current.isSample ? compareSample() : pick('earlier')">
          <GitCompare :size="15" /> {{ current.isSample ? 'Compare with a fixed version' : 'Compare with an earlier one' }}
        </button>
        <button type="button" class="button small" @click="view?.exportCsv()"><Download :size="15" /> Save list as CSV</button>
        <button type="button" class="button small" @click="pick('current')"><FileUp :size="15" /> Open another</button>
        <button type="button" class="button small quiet" @click="close"><X :size="15" /> Close</button>
      </div>
    </div>

    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <RecordingView v-if="current" ref="view" :name="current.name" :recording="current.recording" :earlier="earlier?.recording" />

    <div v-if="isDragging" class="overlay">
      <div data-drop="current" :class="{ over: over === 'current' || !canCompare }">Open this recording</div>
      <div v-if="canCompare" data-drop="earlier" :class="{ over: over === 'earlier' }">Compare with it</div>
    </div>
  </div>
</template>

<style scoped>
.start {
  display: flex;
  flex-wrap: wrap;
  gap: 20px 32px;
  align-items: center;
  justify-content: space-between;
  margin-top: 32px;
  padding: clamp(24px, 4vw, 44px);
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-large);
  background: var(--bg-sunken);
}

.start p {
  margin: 0;
}

.start strong {
  display: block;
  font-size: 21px;
  font-stretch: 110%;
}

.start span {
  color: var(--muted);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.opened {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 24px;
  align-items: center;
  justify-content: space-between;
  margin-top: 28px;
  padding-block: 14px;
  border-block: 1px solid var(--line);
}

.files p {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  margin: 0;
  font-size: 15px;
  overflow-wrap: anywhere;
}

.length,
.against {
  color: var(--muted);
}

.against button {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: var(--radius);
}

.against button:hover {
  background: var(--raised);
  color: var(--text);
}

.problem {
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--bad);
  border-radius: 0 var(--radius) var(--radius) 0;
  background: var(--surface);
}

.overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  gap: 16px;
  padding: 24px;
  background: rgb(15 14 14 / 0.92);
}

.overlay div {
  display: grid;
  flex: 1;
  place-items: center;
  border: 2px dashed var(--line-strong);
  border-radius: var(--radius-large);
  font-size: clamp(18px, 3vw, 26px);
  font-stretch: 110%;
  font-weight: 650;
  text-align: center;
}

.overlay .over {
  border-color: var(--ember);
  background: var(--ember-tint);
}
</style>
