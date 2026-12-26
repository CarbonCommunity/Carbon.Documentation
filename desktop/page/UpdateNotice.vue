<script setup lang="ts">
import { ArrowDownToLine, Check, Download, LoaderCircle, RotateCw, TriangleAlert, X } from '@lucide/vue'
import { computed } from 'vue'
import { DOWNLOAD } from '@/tools/map-editor/model/desktop'
import { desktop } from './tool'
import { isCounting, isUpdateOpen, update, watchUpdates } from './updates'

/** Everything about new versions, opened from the bar. Nobody has to update: only what somebody asked for or turned on happens, see src/updates.ts. */
watchUpdates()

const state = computed(() => update.value?.state)
const isStuck = computed(() => state.value === 'blocked' || (state.value === 'ready' && !!update.value?.hasFailed))
const waits = computed(() => update.value?.work.waits ?? '')
/** In the middle of the window, as the app is about to close. */
const isInFront = computed(() => isCounting(update.value))
const megabytes = (bytes: number) => Math.round(bytes / 1e6)
const changes = computed(() => update.value?.news.flatMap((x) => x.changes).length ?? 0)
const title = computed(() => {
  const version = update.value?.version
  if (state.value === 'loading') return `Downloading version ${version}`
  if (isStuck.value) return `Version ${version} needs your help`
  if (state.value === 'ready') return `Version ${version} is ready`
  return state.value === 'available' ? `Version ${version} is out` : 'You have the newest version'
})

function later() {
  if (state.value === 'ready') desktop.postpone()
  isUpdateOpen.value = false
}
</script>

<template>
  <div v-if="update && (isUpdateOpen || isInFront)" class="place" :class="{ front: isInFront }">
    <section class="update" :class="{ stuck: isStuck }" :role="isInFront ? 'alertdialog' : 'region'" aria-labelledby="update-title">
      <header>
        <LoaderCircle v-if="state === 'loading'" class="sign turning" :size="20" />
        <TriangleAlert v-else-if="isStuck" class="sign" :size="20" />
        <Check v-else-if="state === 'none'" class="sign" :size="20" />
        <ArrowDownToLine v-else class="sign" :size="20" />
        <div>
          <h2 id="update-title" role="status">{{ title }}</h2>
          <p>You have {{ update.current }}</p>
        </div>
        <button type="button" class="icon" :title="isInFront ? 'Later' : 'Close'" :aria-label="isInFront ? 'Later' : 'Close'" @click="later"><X :size="16" /></button>
      </header>

      <div v-if="state === 'loading'" class="loading">
        <div class="bar"><i :style="{ transform: `scaleX(${update.part})` }" /></div>
        <p>{{ update.part >= 1 ? 'Unpacking' : update.size ? `${megabytes(update.part * update.size)} of ${megabytes(update.size)} MB` : `${Math.round(update.part * 100)}%` }}. You can go on working.</p>
      </div>

      <p v-if="state === 'blocked'" class="text">The app may not change the folder it is in. Download the new version and unzip it into a folder of your own, like one in your documents. Your maps, layouts and servers are still there.</p>
      <p v-else-if="isStuck" class="text">It couldn’t be put in place the last time. Close other programs that use the app’s folder and try again, or download it and unzip it over the old one.</p>

      <div v-if="changes && !isStuck" class="news" tabindex="0" aria-label="What’s new">
        <template v-for="x in update.news" :key="x.version">
          <h3>{{ update.news.length > 1 ? `New in ${x.version}` : 'What’s new' }}</h3>
          <ul><li v-for="line in x.changes" :key="line">{{ line }}</li></ul>
        </template>
      </div>

      <p v-if="update.problem" class="text problem" role="alert">{{ update.problem }}</p>

      <footer v-if="isStuck">
        <a class="button small primary" :href="DOWNLOAD" target="_blank"><Download :size="15" /> Download</a>
        <button v-if="state === 'ready'" type="button" class="button small" :disabled="update.isLeaving" @click="desktop.restart()"><RotateCw :size="15" /> Try again</button>
      </footer>
      <footer v-else-if="state === 'ready'">
        <button type="button" class="button small primary" :disabled="update.isLeaving || waits === 'busy' || waits === 'files'" @click="desktop.restart()"><RotateCw :size="15" /> {{ update.isLeaving ? 'Restarting' : 'Restart now' }}</button>
        <button v-if="!update.isLeaving" type="button" class="button small" @click="later">Later</button>
        <p v-if="!update.isLeaving">
          <template v-if="waits === 'shared'">Restarting ends sharing your map.</template>
          <template v-else-if="waits === 'files'">Save the files you changed in the Control Panel first.</template>
          <template v-else-if="waits">The Map Editor is in the middle of something.</template>
          <template v-else-if="isInFront">Restarts by itself in <b>{{ Math.ceil(update.left) }} s</b></template>
          <template v-else>Or it’s put in place when you close the app.</template>
        </p>
      </footer>
      <footer v-else-if="state === 'available'">
        <button type="button" class="button small primary" @click="desktop.update()"><Download :size="15" /> Update<template v-if="update.size"> ({{ megabytes(update.size) }} MB)</template></button>
        <button type="button" class="button small" @click="later">Not now</button>
      </footer>
      <footer v-else-if="state === 'none'">
        <button type="button" class="button small" :disabled="update.isChecking" @click="desktop.checkForUpdate(true)"><RotateCw :size="15" /> {{ update.isChecking ? 'Looking' : 'Look for a new version' }}</button>
      </footer>

      <label v-if="!isInFront" class="automatic">
        <input type="checkbox" :checked="update.isAutomatic" @change="desktop.setAutomatic(($event.target as HTMLInputElement).checked)" />
        <span><b>Update automatically</b>New versions are downloaded by themselves, and put in place while you don’t use the app or when you close it.</span>
      </label>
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

footer b {
  color: var(--text);
  font-weight: 620;
}

.automatic {
  display: flex;
  gap: 10px;
  padding: 11px 15px 13px;
  border-top: 1px solid rgb(255 255 255 / 0.08);
  color: var(--muted);
  font-size: 13px;
  cursor: pointer;
}

.automatic input {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  accent-color: #5c7a2e;
}

.automatic b {
  display: block;
  color: var(--text);
  font-weight: 620;
}

@media (prefers-reduced-motion: reduce) {
  .turning {
    animation: none;
  }
}
</style>
