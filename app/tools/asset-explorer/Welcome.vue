<script setup lang="ts">
import { computed } from 'vue'
import FolderPicker from '../rust-files/FolderPicker.vue'
import type { RustFiles } from '../rust-files/use-rust-files'
import { SECTIONS } from './kinds'

/** What is there before a folder is open, and while it opens. */
const props = defineProps<{ files: RustFiles; /** Why the list of assets couldn't be made. */ problem: string }>()
defineEmits<{ retry: [] }>()

const { step, folder, found, indexed, library, error } = props.files
const count = (value: number) => value.toLocaleString('en-US')

const isBusy = computed(() => !!step.value || (!!library.value && !props.problem))
const progress = computed(() => {
  if (step.value === 'scan') return { part: 0.05, text: `Looking through ${folder.value}` }
  if (step.value === 'index') return { part: 0.1 + 0.6 * (indexed.value / (found.value || 1)), text: `Opening ${folder.value}` }
  return { part: 0.85, text: 'Listing every asset' }
})
/** Everything but the first and last, which aren't something to look at by themselves. */
const kinds = SECTIONS.slice(1, -1)
</script>

<template>
  <div class="welcome">
    <div class="text">
      <h1>Asset Explorer</h1>
      <p class="lead">Look through everything in Rust’s files: prefabs and models in 3D, textures, sounds, fonts, and the sprites your interfaces can use, each with a path to copy into your plugin.</p>

      <div v-if="isBusy" class="busy" role="status">
        <div class="bar"><i :style="{ transform: `scaleX(${progress.part})` }" /></div>
        <p>{{ progress.text }}<template v-if="step === 'index'">, {{ count(indexed) }} of {{ count(found) }}</template></p>
      </div>
      <template v-else>
        <FolderPicker :files="files" class="picker" />
        <p class="hint">Pick the folder Rust is installed in. With Steam that’s steamapps › common › Rust. A Ferrite client works too.</p>
        <p v-if="error" class="problem" role="alert">{{ error }}</p>
        <p v-if="problem" class="problem" role="alert">The files couldn’t be listed. {{ problem }} <button type="button" class="link" @click="$emit('retry')">Try again</button></p>
      </template>
      <p class="private">The files are read on this computer and never uploaded.</p>
    </div>
    <ul aria-label="What you can look through">
      <li v-for="x in kinds" :key="x.id"><component :is="x.icon" :size="20" /><strong>{{ x.name }}</strong><span>{{ x.about }}</span></li>
    </ul>
  </div>
</template>

<style scoped>
.welcome {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 48px 72px;
  align-items: center;
  max-width: 1200px;
  min-height: calc(100dvh - var(--bar));
  margin: 0 auto;
  padding: 48px 32px;
}

h1 {
  font-size: clamp(36px, 5vw, 58px);
  font-stretch: 116%;
  font-weight: 700;
  line-height: 1.02;
  letter-spacing: -0.03em;
}

.lead {
  max-width: 34em;
  margin-top: 18px;
  color: var(--muted);
  font-size: 18px;
}

.picker {
  margin-top: 30px;
}

.picker :deep(.button) {
  min-height: 44px;
  padding: 0 18px;
  font-size: 15px;
}

.picker :deep(.button:not(.quiet)) {
  border-color: transparent;
  background: var(--ember-deep);
  color: #fff;
}

.hint {
  max-width: 34em;
  margin-top: 14px;
  color: var(--muted);
  font-size: 14.5px;
}

.private {
  margin-top: 10px;
  color: var(--faint);
  font-size: 14px;
}

.problem {
  max-width: 34em;
  margin-top: 12px;
  color: var(--warn);
  font-size: 14.5px;
}

.link {
  text-decoration: underline;
}

.busy {
  max-width: 420px;
  margin-top: 34px;
  color: var(--muted);
  font-size: 14.5px;
  font-variant-numeric: tabular-nums;
}

.bar {
  height: 3px;
  margin-bottom: 10px;
  overflow: hidden;
  background: var(--line-strong);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

ul {
  padding: 0;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr);
  padding: 13px 0;
  border-top: 1px solid var(--line);
}

li:first-child {
  border-top: 0;
}

li svg {
  grid-row: span 2;
  margin-top: 3px;
  color: var(--ember);
}

li strong {
  font-weight: 600;
}

li span {
  color: var(--muted);
  font-size: 14.5px;
  line-height: 1.5;
}

@media (max-width: 900px) {
  .welcome {
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    padding: 36px 20px;
  }
}
</style>
