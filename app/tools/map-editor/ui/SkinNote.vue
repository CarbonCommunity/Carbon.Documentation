<script setup lang="ts">
import { ExternalLink, FolderOpen, LoaderCircle } from '@lucide/vue'
import { computed, inject, onScopeDispose, ref, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'

/** What there is to say about a skin ID: how it looks, or why it can't be seen. */
const props = defineProps<{ id: string; path: string }>()
const { skins, client } = inject(editorKey)!
const { isOpen, kept, problem, isRefused, isPlain, known, loading } = skins
const input = useTemplateRef('input')

const skin = computed(() => known.get(props.id))
const isLoading = computed(() => loading.has(props.id))
const link = computed(() => `https://steamcommunity.com/sharedfiles/filedetails/?id=${props.id}`)

/** The skins this prefab can have. Null until that is known. */
const types = ref<string[] | null>(null)
watch([() => props.path, client], async ([path, from]) => {
  types.value = null
  const found = await from?.skinTypes(path).catch(() => null)
  if (path === props.path && found) types.value = found
}, { immediate: true })
const isOther = computed(() => !!skin.value && !!types.value && !types.value.includes(skin.value.itemType))

const icon = ref('')
watch(skin, (value) => {
  URL.revokeObjectURL(icon.value)
  const file = value?.files.get('icon.png')
  icon.value = file ? URL.createObjectURL(file) : ''
}, { immediate: true })
onScopeDispose(() => URL.revokeObjectURL(icon.value))

function choose() {
  if (isPlain.value) input.value?.click()
  else void skins.pick()
}

function takeFiles() {
  const files = input.value?.files
  if (files?.length) skins.takeFiles(files)
  if (input.value) input.value.value = ''
}
</script>

<template>
  <div class="skin">
    <template v-if="skin">
      <img v-if="icon" :src="icon" alt="" width="40" height="40" />
      <p class="note">
        <span v-if="isLoading && !isOther" class="loading" role="status"><LoaderCircle :size="13" class="spin" /> Loading skin…</span>
        <span v-if="isOther">This skin is for something else: {{ skin.itemType }}. </span>
        <a :href="link" target="_blank" rel="noopener">Steam page <ExternalLink :size="12" /></a>
      </p>
    </template>
    <p v-else-if="isLoading" class="note loading" role="status"><LoaderCircle :size="13" class="spin" /> Loading skin…</p>
    <p v-else-if="skin === null" class="note">
      This skin isn’t on your computer, so the map shows the plain one. Steam downloads skins you subscribe to.
      <a :href="link" target="_blank" rel="noopener">Steam page <ExternalLink :size="12" /></a>
    </p>
    <template v-else-if="!isOpen">
      <button v-if="kept" type="button" class="button small" @click="skins.reopen()"><FolderOpen :size="15" /> Show skins again</button>
      <template v-else>
        <p class="note">To see it on the map, pick the folder Steam keeps Rust’s skins in: <code>steamapps\workshop\content\252490</code></p>
        <button type="button" class="button small" @click="choose"><FolderOpen :size="15" /> Choose folder</button>
      </template>
      <p v-if="problem" class="note" role="status">{{ problem }}</p>
      <p v-if="isRefused" class="note" role="status">
        Did the browser refuse the folder? It does that for anything in Program Files.
        <button type="button" class="other" @click="input?.click()">Pick it the other way</button>
      </p>
      <p v-else-if="isPlain && !kept" class="note">The browser may call it an upload, but the files stay on this computer.</p>
    </template>
    <input ref="input" type="file" webkitdirectory multiple hidden @change="takeFiles" />
  </div>
</template>

<style scoped>
.skin {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  padding: 3px 0 4px;
}

.skin img {
  object-fit: contain;
  background: var(--raised);
}

.skin .note {
  flex: 1;
  min-width: 140px;
}

.skin > .button ~ .note,
.skin > .note:has(code) {
  flex-basis: 100%;
}

.loading {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-right: 8px;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}

.skin code {
  overflow-wrap: anywhere;
}

.skin a {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}

.skin a,
.other {
  color: var(--text);
  text-decoration: underline;
}
</style>
