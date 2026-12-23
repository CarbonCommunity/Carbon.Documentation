<script setup lang="ts">
import { Check, Copy, FileUp, FolderOpen } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { canPickFolder, commandFor, type Maker, MAKERS, ServerFolder, type WantedMap } from '../format/server-folder'

/** Gets the map that a server makes from a size and a seed: found in its folder, or made there with one command. */
const props = defineProps<{ wanted: WantedMap; isBusy: boolean }>()
const emit = defineEmits<{ open: [file: File]; choose: [] }>()

const folder = shallowRef<ServerFolder | null>(null)
const problem = ref('')
const kind = ref<Maker['kind']>('server')
const isValid = computed(() => Number.isInteger(props.wanted.size) && Number.isInteger(props.wanted.seed) && props.wanted.seed >= 0 && props.wanted.seed <= 2147483647)
const command = computed(() => commandFor(folder.value?.maker ?? MAKERS[kind.value], props.wanted))
/** Whether this map was there before anything had to be run. */
const ready = shallowRef<File | null>(null)
const isLooking = ref(false)

let timer: ReturnType<typeof setTimeout> | undefined
/** Goes up when something else is wanted, so what is still being looked for doesn't count anymore. */
let round = 0

const EVERY = 1500

async function look(from: ServerFolder, isFirst: boolean, sizeBefore = -1) {
  const now = round
  let found: File | null = null
  try {
    found = await from.find(props.wanted)
  } catch (ex) {
    // A file that is being written can't be read for a moment.
    if (isFirst) problem.value = `The folder can’t be read anymore. ${(ex as Error).message}`
  }
  if (now !== round) return
  isLooking.value = false
  if (isFirst && found) return void (ready.value = found)
  // Whole once it stopped growing.
  if (found && found.size === sizeBefore && !props.isBusy) return emit('open', found)
  timer = setTimeout(() => void look(from, false, found?.size ?? -1), EVERY)
}

function start() {
  clearTimeout(timer)
  round++
  ready.value = null
  problem.value = ''
  if (!folder.value || !isValid.value) return
  isLooking.value = true
  // Dragging the size shouldn't read the folder for every step.
  const from = folder.value
  timer = setTimeout(() => void look(from, true), 250)
}
watch([folder, () => props.wanted.size, () => props.wanted.seed], start)
onBeforeUnmount(() => {
  round++
  clearTimeout(timer)
  clearTimeout(copied)
})

async function pick() {
  problem.value = ''
  try {
    folder.value = await ServerFolder.pick()
  } catch (ex) {
    if (!(ex instanceof DOMException && ex.name === 'AbortError')) problem.value = (ex as Error).message
  }
}

const wasCopied = ref(false)
let copied: ReturnType<typeof setTimeout> | undefined
async function copy() {
  await navigator.clipboard.writeText(command.value)
  wasCopied.value = true
  clearTimeout(copied)
  copied = setTimeout(() => (wasCopied.value = false), 2000)
}
</script>

<template>
  <div class="server">
    <template v-if="canPickFolder">
      <p v-if="folder" class="where"><FolderOpen :size="15" /> <span>{{ folder.name }}</span> <button type="button" class="link" @click="pick">Change</button></p>
      <template v-else>
        <p class="hint">Only a Rust server’s own files can make this map. Choose the folder of a server on this computer.</p>
        <button type="button" class="button primary" @click="pick"><FolderOpen :size="15" /> Choose server folder</button>
      </template>
    </template>
    <template v-else>
      <p class="hint">Only a Rust server’s own files can make this map. Which one do you have?</p>
      <div class="segments wide" role="group" aria-label="The kind of server">
        <button type="button" :aria-pressed="kind === 'server'" @click="kind = 'server'">Rust today</button>
        <button type="button" :aria-pressed="kind === 'generator'" @click="kind = 'generator'">New engine</button>
      </div>
    </template>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p v-if="!isValid" class="problem" role="alert">The seed has to be a whole number from 0 to 2147483647.</p>
    <template v-else-if="ready">
      <p class="hint">This map was made there before.</p>
      <button type="button" class="button primary" @click="emit('open', ready)">Open map</button>
    </template>
    <template v-else-if="(folder && !isLooking) || !canPickFolder">
      <p class="hint">Open a terminal in the server’s folder and run this:</p>
      <div class="command"><code>{{ command }}</code><button type="button" class="button small" @click="copy"><component :is="wasCopied ? Check : Copy" :size="14" /> {{ wasCopied ? 'Copied' : 'Copy' }}</button></div>
      <p v-if="canPickFolder" class="wait" role="status"><i /> Waiting for the map. It opens here by itself, usually after a minute or two.</p>
      <button v-else type="button" class="button primary" @click="emit('choose')"><FileUp :size="15" /> Choose the finished map</button>
      <p v-if="(folder?.maker.kind ?? kind) === 'server'" class="hint">This starts a server next to your own. Close it with Ctrl+C once the map is there. It is in <code>server/mapeditor</code>.</p>
    </template>
  </div>
</template>

<style scoped>
.server {
  display: grid;
  gap: 10px;
}

.hint,
.where,
.wait {
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.where {
  display: flex;
  align-items: center;
  gap: 7px;
}

.where span {
  overflow: hidden;
  color: var(--text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link {
  color: var(--text);
  text-decoration: underline;
}

.command {
  display: grid;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 2px;
  background: var(--well);
}

.command code {
  overflow-wrap: anywhere;
  color: var(--text);
  font-size: 12.5px;
  line-height: 1.5;
  user-select: all;
}

.command .button {
  justify-self: end;
}

.wait i {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 5px;
  background: var(--ember);
  animation: wait 1.2s ease-in-out infinite alternate;
}

.problem {
  color: var(--warn);
}

@keyframes wait {
  to {
    opacity: 0.2;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wait i {
    animation: none;
  }
}
</style>
