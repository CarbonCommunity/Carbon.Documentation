<script setup lang="ts">
import { ArrowDownToLine, ChevronDown, ChevronUp, Download, LoaderCircle, RotateCw, TriangleAlert, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { type AppUpdate, desktopApp, DOWNLOAD } from '@/tools/map-editor/model/desktop'

/** Tells about a newer version and puts it in place. There is no "Later": only time to finish something. */
const props = defineProps<{
  hasMap: boolean
  /** Nothing is being made, opened or saved, and nobody else is in the map. */
  isFree: boolean
  isShared: boolean
  /** Keeps the newest changes. Gives whether the app can close without losing any. */
  keep: () => Promise<boolean>
}>()

const desktop = desktopApp()!
/** Time until the app restarts by itself, with a map open and without one (s). */
const WITH_MAP = 10 * 60
const WITHOUT = 15
/** After the changes couldn't be kept (s). */
const AGAIN = 60
/** The version the app closed for. If it still wants to be put in place after that, it didn't work, and trying by itself would never end. */
const TRIED = 'carbon-map-editor-update-tried'

const update = ref<AppUpdate | null>(null)
const left = ref(WITHOUT)
const isOpen = ref(true)
const isGone = ref(false)
const isLeaving = ref(false)
const hasFailed = ref(false)
const problem = ref('')

const isReady = computed(() => update.value?.state === 'ready')
const isMoved = computed(() => update.value?.state === 'moved')
const isStuck = computed(() => isMoved.value || update.value?.state === 'blocked' || (isReady.value && hasFailed.value))
/** In the middle of the window, as there is nothing else to do. */
const isInFront = computed(() => isReady.value && !isStuck.value && !props.hasMap && props.isFree)
const clock = computed(() => (left.value >= 60 ? `${Math.floor(left.value / 60)}:${String(Math.floor(left.value % 60)).padStart(2, '0')}` : `${Math.ceil(left.value)} s`))
const megabytes = (bytes: number) => Math.round(bytes / 1e6)
const changes = computed(() => update.value?.news.flatMap((x) => x.changes).length ?? 0)

const restartClock = () => (left.value = props.hasMap ? WITH_MAP : WITHOUT)
watch(() => props.hasMap, restartClock)

function take(next: AppUpdate | null) {
  if (next?.state === 'ready' && update.value?.state !== 'ready') {
    hasFailed.value = localStorage.getItem(TRIED) === next.version
    isGone.value = false
    isOpen.value = true
    restartClock()
  }
  update.value = next
}

async function restart() {
  if (isLeaving.value || !update.value) return
  isLeaving.value = true
  problem.value = ''
  if (!(await props.keep().catch(() => false))) {
    problem.value = 'Your newest changes couldn’t be kept on this computer. Save the map with Ctrl S, then update.'
    isOpen.value = true
    left.value = AGAIN
    isLeaving.value = false
    return
  }
  localStorage.setItem(TRIED, update.value.version)
  desktop.restart()
  // Still here: something was changed in the last moment, and they chose to stay.
  setTimeout(() => {
    localStorage.removeItem(TRIED)
    isLeaving.value = false
    restartClock()
  }, 8000)
}

let last = Date.now()
const timer = setInterval(() => {
  const now = Date.now()
  // After the computer slept, there is still time.
  const passed = Math.min(2, (now - last) / 1000)
  last = now
  if (!isReady.value || isStuck.value || isLeaving.value || !props.isFree) return
  left.value = Math.max(0, left.value - passed)
  if (!left.value) void restart()
}, 500)

const onOnline = () => desktop.checkForUpdate()
onMounted(() => {
  desktop.onUpdate(take)
  addEventListener('online', onOnline)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  removeEventListener('online', onOnline)
})
</script>

<template>
  <div v-if="update && !isGone" class="place" :class="{ front: isInFront }">
    <section class="update" :class="{ stuck: isStuck }" :role="isInFront ? 'alertdialog' : 'region'" aria-labelledby="update-title">
      <header>
        <LoaderCircle v-if="update.state === 'loading'" class="sign turning" :size="20" />
        <TriangleAlert v-else-if="isStuck" class="sign" :size="20" />
        <ArrowDownToLine v-else class="sign" :size="20" />
        <div>
          <h2 id="update-title" role="status">{{ update.state === 'loading' ? `Downloading version ${update.version}` : isMoved ? 'This app gets no more updates' : isStuck ? `Version ${update.version} needs your help` : `Version ${update.version} is ready` }}</h2>
          <p>You have {{ update.current }}</p>
        </div>
        <button v-if="!isInFront && changes && !isStuck" type="button" class="icon" :title="isOpen ? 'Show less' : 'What’s new'" :aria-label="isOpen ? 'Show less' : 'What’s new'" :aria-expanded="isOpen" @click="isOpen = !isOpen"><component :is="isOpen ? ChevronDown : ChevronUp" :size="16" /></button>
        <button v-else-if="isStuck" type="button" class="icon" title="Hide until the next start" aria-label="Hide until the next start" @click="isGone = true"><X :size="16" /></button>
      </header>

      <div v-if="update.state === 'loading'" class="loading">
        <div class="bar"><i :style="{ transform: `scaleX(${update.part})` }" /></div>
        <p>{{ update.part >= 1 ? 'Unpacking' : update.size ? `${megabytes(update.part * update.size)} of ${megabytes(update.size)} MB` : `${Math.round(update.part * 100)}%` }}. You can go on working.</p>
      </div>

      <template v-if="isMoved">
        <p class="text">The Map Editor doesn’t need to be installed any more. It comes as a zip now, which keeps itself up to date.</p>
        <ol class="text">
          <li>Download it, and unzip it into a folder of your own.</li>
          <li>Save your map, close this app, and open the new one from that folder.</li>
          <li>Uninstall this one in Windows’ settings.</li>
        </ol>
        <p class="text">Your settings and the safety copies of your maps come along.</p>
      </template>
      <p v-else-if="update.state === 'blocked'" class="text">The app may not change the folder it is in. Download the new version and unzip it into a folder of your own, like one in your documents. Your maps are still there.</p>
      <p v-else-if="isStuck" class="text">It couldn’t be put in place the last time. Close other programs that use the app’s folder and try again, or download it and unzip it over the old one.</p>

      <div v-if="changes && (isOpen || isInFront) && !isStuck" class="news" tabindex="0" aria-label="What’s new">
        <template v-for="x in update.news" :key="x.version">
          <h3>{{ update.news.length > 1 ? `New in ${x.version}` : 'What’s new' }}</h3>
          <ul><li v-for="line in x.changes" :key="line">{{ line }}</li></ul>
        </template>
      </div>

      <p v-if="problem" class="text problem" role="alert">{{ problem }}</p>

      <footer v-if="isStuck">
        <a class="button small primary" :href="DOWNLOAD" target="_blank"><Download :size="15" /> Download</a>
        <button v-if="isReady" type="button" class="button small" :disabled="isLeaving" @click="restart"><RotateCw :size="15" /> Try again</button>
      </footer>
      <footer v-else-if="isReady">
        <button type="button" class="button small primary" :disabled="isLeaving || (!isFree && !isShared)" @click="restart"><RotateCw :size="15" /> {{ isLeaving ? 'Restarting' : 'Update now' }}</button>
        <p v-if="!isLeaving">
          <template v-if="isShared">Waits until you stop sharing. Updating now ends it.</template>
          <template v-else-if="!isFree">Waits until this is done.</template>
          <template v-else>Restarts by itself in <b>{{ clock }}</b><span v-if="hasMap">Your map is kept.</span></template>
        </p>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.place {
  position: fixed;
  right: 16px;
  bottom: 44px;
  z-index: 1000;
  width: min(400px, calc(100vw - 32px));
}

.place.front {
  inset: 0;
  display: grid;
  place-items: center;
  width: auto;
  background: rgb(8 14 16 / 0.66);
}

.update {
  width: 100%;
  border: 1px solid rgb(255 255 255 / 0.12);
  border-top: 3px solid var(--sign);
  background: #1a1c18;
  box-shadow: 0 14px 44px rgb(0 0 0 / 0.5);
  color: var(--text);
  font-size: 14px;
  line-height: 1.45;
  --sign: #8fb14a;
}

.front .update {
  width: min(520px, calc(100vw - 32px));
}

.update.stuck {
  --sign: var(--warn);
}

header {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 13px 12px 12px 15px;
}

header > div {
  flex: 1;
  min-width: 0;
}

.sign {
  flex: none;
  margin-top: 1px;
  color: var(--sign);
}

.turning {
  animation: turn 1.1s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 640;
  line-height: 1.35;
}

p {
  margin: 0;
  color: var(--muted);
}

.icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  color: var(--muted);
}

.icon:hover {
  background: rgb(255 255 255 / 0.08);
  color: var(--text);
}

.loading,
.text {
  padding: 0 15px 13px;
}

.loading p {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.problem {
  color: var(--warn);
}

.bar {
  height: 5px;
  margin-bottom: 7px;
  overflow: hidden;
  background: var(--line-strong);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--sign);
  transform-origin: left;
  transition: transform 0.25s;
}

.news {
  max-height: min(230px, 32vh);
  padding: 11px 15px 13px;
  overflow-y: auto;
  border-top: 1px solid rgb(255 255 255 / 0.08);
  scrollbar-width: thin;
}

.front .news {
  max-height: 46vh;
}

h3 {
  margin: 0 0 5px;
  font-size: 13px;
  font-weight: 620;
  line-height: 1.4;
}

ul {
  display: grid;
  gap: 5px;
  margin: 0;
  padding: 0 0 0 16px;
  color: var(--muted);
  font-size: 13.5px;
  list-style: square;
}

ol {
  display: grid;
  gap: 5px;
  margin: 0 0 0 18px;
  color: var(--text);
  list-style: decimal;
}

ul + h3 {
  margin-top: 13px;
}

li::marker {
  color: var(--sign);
}

footer {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 15px;
  border-top: 1px solid rgb(255 255 255 / 0.08);
}

footer .button {
  flex: none;
  gap: 7px;
  border-radius: 0;
}

footer .primary,
footer .primary:hover:not(:disabled) {
  border-color: transparent;
  background: #5c7a2e;
  color: #fff;
}

footer .primary:hover:not(:disabled) {
  background: #6b8d37;
}

footer p {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

footer p span {
  display: block;
}

footer b {
  color: var(--text);
  font-weight: 620;
}

@media (prefers-reduced-motion: reduce) {
  .turning {
    animation: none;
  }
}
</style>
