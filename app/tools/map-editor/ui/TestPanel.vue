<script setup lang="ts">
import { Check, Copy, FolderOpen, LocateFixed, Play, RefreshCw, Square, Trash2 } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { desktopApp, type TestBranch } from '../model/desktop'
import type { MapTester } from './use-map-test'

/** Plays the open map in Rust, on a server on this computer. */
const props = defineProps<{ tester: MapTester }>()

const app = desktopApp()!.test
const BRANCHES: { id: TestBranch; name: string }[] = [{ id: 'public', name: 'Public' }, { id: 'release', name: 'Release' }, { id: 'staging', name: 'Staging' }]
/** Every map leaves something behind in the server (MB). */
const A_LOT = 14_000

const { isBehind, problem, work } = props.tester
const test = computed(() => props.tester.test.value)
const step = computed(() => test.value?.step ?? 'off')
const isRemoving = ref(false)

const status = computed(() => {
  if (!test.value || step.value !== 'on') return ''
  const isNewest = !isBehind.value
  if (test.value.isPlaying) return isNewest ? 'The game has the newest map.' : 'You changed the map since the game got it.'
  return `The server is ready${isNewest ? '' : ', with an older version of the map'}. In Rust, press F1 and paste this:`
})

const command = computed(() => `connect ${test.value?.address}`)
const isCopied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
async function copy() {
  // When it isn't allowed, a click on the text still selects all of it.
  await navigator.clipboard.writeText(command.value).then(() => (isCopied.value = true), () => {})
  clearTimeout(timer)
  timer = setTimeout(() => (isCopied.value = false), 2000)
}

onMounted(app.look)
onBeforeUnmount(() => clearTimeout(timer))

function remove() {
  if (isRemoving.value) app.remove()
  isRemoving.value = !isRemoving.value
}
</script>

<template>
  <div v-if="test" class="panel-body test">
    <section>
      <template v-if="work">
        <p class="note" role="status">{{ work.text }}<template v-if="work.part !== null">, {{ Math.floor(work.part * 100) }}%</template></p>
        <div class="bar" :class="{ unknown: work.part === null }"><i :style="work.part === null ? undefined : { transform: `scaleX(${work.part})` }" /></div>
      </template>
      <template v-else-if="step === 'off'">
        <button type="button" class="button primary" title="F5" @click="tester.send"><Play />Test this map</button>
        <p class="note">{{ test.isInstalled ? 'Starts a server on this computer that you join with Rust. You are an admin there, and nobody else can join.' : 'Downloads Rust’s server first: about 3 GB, 9 GB on the disk, with Carbon. Then it starts on this computer, and you join it with Rust.' }}</p>
      </template>
      <template v-else>
        <p class="note" role="status">{{ status }}</p>
        <div v-if="!test.isPlaying" class="command"><code>{{ command }}</code><button type="button" class="button primary" @click="copy"><component :is="isCopied ? Check : Copy" />{{ isCopied ? 'Copied' : 'Copy' }}</button></div>
        <button type="button" class="button" :class="{ primary: test.isPlaying }" title="F5. Players stay connected, and stay where they are" @click="tester.send"><RefreshCw />{{ test.isPlaying ? 'Update the map in the game' : 'Update the map' }}</button>
        <button v-if="test.isPlaying" type="button" class="button" title="Takes you to what is in the middle of the picture here" @click="tester.bring"><LocateFixed />Bring me here in the game</button>
      </template>
      <p v-if="test.memory > A_LOT" class="note problem">The server takes {{ Math.round(test.memory / 1000) }} GB of memory by now. Stop it and test again to free it.</p>
      <p v-if="problem" class="note problem" role="alert">{{ problem }} <button v-if="step === 'off'" type="button" class="link" @click="app.showLog">Show the server’s log</button></p>
      <button v-if="step !== 'off' && step !== 'stopping' && step !== 'moving'" type="button" class="button danger" @click="app.stop"><Square />{{ step === 'loading' ? 'Pause the download' : 'Stop the test' }}</button>
    </section>

    <section>
      <h3>Version</h3>
      <div class="named"><span>Branch</span>
        <div class="segments" role="group" aria-label="Branch"><button v-for="x in BRANCHES" :key="x.id" type="button" :disabled="step !== 'off'" :aria-pressed="test.branch === x.id" @click="app.setBranch(x.id)">{{ x.name }}</button></div>
      </div>
      <p class="note">Your Rust has to be the same version, with the new engine.</p>
    </section>

    <section v-if="step === 'off'">
      <h3>Server</h3>
      <p class="path" :title="test.home">{{ test.home }}</p>
      <div class="row">
        <button type="button" class="button" @click="app.pickHome"><FolderOpen />Pick another folder</button>
        <button v-if="test.isInstalled" type="button" class="button danger" @click="remove" @blur="isRemoving = false"><Trash2 />{{ isRemoving ? 'Delete it, 9 GB?' : 'Delete the server' }}</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.bar {
  height: 4px;
  overflow: hidden;
  background: var(--well);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

.bar.unknown i {
  width: 30%;
  animation: pass 1.4s linear infinite;
}

@keyframes pass {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(334%);
  }
}

.path {
  overflow: hidden;
  color: var(--muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px;
}

code {
  padding: 3px 7px;
  background: var(--well);
  color: var(--text);
  font-size: 12px;
  user-select: all;
}

.link {
  color: var(--text);
  text-decoration: underline;
}

.segments button:disabled {
  opacity: 0.5;
}

@media (prefers-reduced-motion: reduce) {
  .bar.unknown i {
    width: 100%;
    animation: none;
    opacity: 0.4;
  }
}
</style>
