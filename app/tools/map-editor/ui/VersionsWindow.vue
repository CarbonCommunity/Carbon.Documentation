<script setup lang="ts">
import { Trash2, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import { dropMap, keptVersions, type Version } from '../format/kept-maps'

/** The earlier versions of the open map, and the other maps that are kept in this browser. */
const props = defineProps<{
  /** The open map. */
  map?: string
  /** Keeps what isn't kept yet, so the list has everything. */
  keep: () => Promise<void>
}>()
const emit = defineEmits<{ open: [version: Version]; close: [] }>()

const window = useTemplateRef('window')
const list = shallowRef<Version[]>([])
const isReady = ref(false)
const problem = ref('')
/** Deleting asks once more, on the button itself. */
const asked = ref('')
const pictures = new Map<Version, string>()

const own = computed(() => list.value.filter((x) => x.map === props.map))
const others = computed(() => list.value.filter((x) => x.map !== props.map && x.isLast))
const shown = computed(() => [
  { name: props.map ? 'This map' : '', versions: own.value },
  { name: 'Other maps', versions: others.value },
].filter((x) => x.versions.length))

const WHY: Record<Version['why'], string> = { opened: 'As the file was opened', saved: 'As it was saved', work: 'While you worked', back: 'After going back' }

async function load() {
  try {
    list.value = await keptVersions()
  } catch {
    problem.value = 'This browser doesn’t let the editor keep anything, so there are no earlier versions.'
  }
  isReady.value = true
}

onMounted(async () => {
  window.value?.showModal()
  await props.keep()
  await load()
})
onBeforeUnmount(() => {
  for (const x of pictures.values()) URL.revokeObjectURL(x)
})

function pictureOf(version: Version) {
  if (!version.picture) return
  if (!pictures.has(version)) pictures.set(version, URL.createObjectURL(version.picture))
  return pictures.get(version)
}

async function forget({ map }: Version) {
  if (asked.value !== map) return void (asked.value = map)
  asked.value = ''
  await dropMap(map).catch(() => {})
  await load()
}

function whenOf(time: number) {
  const minutes = Math.round((Date.now() - time) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const date = new Date(time)
  const clock = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === new Date().toDateString()) return `Today, ${clock}`
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${clock}`
}
</script>

<template>
  <dialog ref="window" class="versions" aria-labelledby="versions-title" @close="emit('close')" @click.self="window?.close()">
    <header><h2 id="versions-title">Earlier versions</h2><button type="button" class="icon" title="Close (Esc)" aria-label="Close" @click="window?.close()"><X :size="14" /></button></header>
    <p v-if="problem" class="note" role="alert">{{ problem }}</p>
    <p v-else class="note">The editor keeps up to ten versions of a map on this computer while you work. Going back loses nothing: the map as it is now stays in this list.</p>
    <div class="lists">
      <section v-for="part in shown" :key="part.name">
        <h3 v-if="part.name">{{ part.name }}</h3>
        <ul>
          <li v-for="x in part.versions" :key="x.id" :class="{ now: x.map === map && x.isLast }">
            <img v-if="pictureOf(x)" :src="pictureOf(x)" alt="" width="44" height="44" />
            <span v-else class="empty" />
            <p>
              <b>{{ x.map === map ? whenOf(x.time) : x.name }}</b>
              <span>{{ x.map === map ? WHY[x.why] : whenOf(x.time) }} · {{ x.objects.toLocaleString('en-US') }} objects</span>
            </p>
            <template v-if="x.map === map">
              <span v-if="x.isLast" class="mark">Open now</span>
              <button v-else type="button" class="button" @click="emit('open', x)">Go back to it</button>
            </template>
            <template v-else>
              <button type="button" class="button" @click="emit('open', x)">Open</button>
              <button type="button" class="button forget" :title="asked === x.map ? '' : `Delete ${x.name} from this list. A saved file stays.`" :aria-label="asked === x.map ? undefined : `Delete ${x.name}`" @click="forget(x)" @blur="asked = ''"><template v-if="asked === x.map">Delete it</template><Trash2 v-else :size="13" /></button>
            </template>
          </li>
        </ul>
      </section>
      <p v-if="isReady && !problem && !shown.length" class="note">There is nothing here yet. The first version comes a moment after a map opens.</p>
    </div>
  </dialog>
</template>

<style scoped>
.versions {
  display: flex;
  flex-direction: column;
  width: min(440px, calc(100vw - 24px));
  max-height: min(600px, calc(100dvh - 48px));
  margin: auto;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
}

.versions::backdrop {
  background: rgb(0 0 0 / 0.45);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 7px 5px 12px;
}

h2 {
  font-size: 14px;
  font-weight: 640;
}

.note {
  padding: 0 12px 9px;
  color: var(--muted);
}

.lists {
  min-height: 60px;
  overflow-y: auto;
  border-top: 1px solid var(--line);
}

h3 {
  padding: 9px 12px 3px;
}

.lists > .note {
  padding-top: 12px;
}

ul {
  margin: 0;
  padding: 0 0 5px;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 0;
  padding: 4px 9px 4px 12px;
}

li:hover {
  background: var(--raised);
}

li.now {
  background: var(--ember-tint);
}

img,
.empty {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: var(--radius);
  background: var(--well);
}

li p {
  flex: 1;
  min-width: 0;
}

li b,
li p span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

li b {
  font-weight: 600;
}

li p span {
  color: var(--muted);
}

.mark {
  padding-right: 6px;
  color: var(--ember);
}

.button {
  flex: none;
  gap: 5px;
  min-height: 24px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--radius);
  background: var(--line-strong);
  color: var(--text);
  font-size: 12.5px;
  font-weight: 560;
}

.button:hover {
  background: var(--ember-deep);
}

.forget {
  background: none;
  color: var(--muted);
}

.forget:hover {
  background: #7a3226;
  color: #fff;
}
</style>
