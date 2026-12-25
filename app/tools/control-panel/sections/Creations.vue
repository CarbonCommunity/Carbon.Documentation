<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { CONTENT_KINDS, searchContent, type Content, type ContentKind } from '../../server/calls'
import { number, plural } from '../format'
import { usePanel } from '../panel'
import { messageOf } from '../toasts'
import ContentPicture from '../ui/ContentPicture.vue'
import Notice from '../ui/Notice.vue'
import { KIND_NAMES, useContentFiles } from '../use-content'
import CreationPanel from './CreationPanel.vue'

const PAGE = 60

const { session, detail, pick } = usePanel()
const urlOf = useContentFiles()
const search = ref('')
const kind = ref<ContentKind | ''>('')
const items = shallowRef<Content[] | null>(null)
const total = ref(0)
const isLoading = ref(false)
const problem = ref('')
/** What is picked but not in the list, like a photo opened from someone's inventory. */
const other = shallowRef<Content | null>(null)
const picked = computed(() => items.value?.find((x) => x.netId === detail.value) ?? (other.value?.netId === detail.value ? other.value : null))

let run = 0
async function load(isMore = false) {
  const mine = ++run
  isLoading.value = true
  problem.value = ''
  try {
    const before = isMore ? (items.value ?? []) : []
    const found = await searchContent(session.link, kind.value ? [kind.value] : CONTENT_KINDS, search.value.trim(), before.length, PAGE)
    if (mine !== run) return
    // Something new on the server moves the rest along, so the next page can start with what is already here.
    const known = new Set(before.map((x) => x.netId))
    items.value = [...before, ...found.items.filter((x) => !known.has(x.netId))]
    total.value = found.total
  } catch (error) {
    if (mine !== run) return
    problem.value = messageOf(error)
  }
  isLoading.value = false
}

let timer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(load, 350)
})
watch(kind, () => load(), { immediate: true })
onUnmounted(() => {
  clearTimeout(timer)
  run++
})

watch(
  [detail, items],
  async ([netId]) => {
    if (!netId || !items.value || picked.value) return
    try {
      const found = await searchContent(session.link, CONTENT_KINDS, netId, 0, PAGE)
      if (detail.value !== netId) return
      other.value = found.items.find((x) => x.netId === netId) ?? null
      if (!other.value) pick('')
    } catch {
      pick('')
    }
  },
  { immediate: true }
)

function removed(isGone: (content: Content) => boolean) {
  const left = items.value?.filter((x) => !isGone(x)) ?? []
  total.value -= (items.value?.length ?? 0) - left.length
  items.value = left
  pick('')
}

const authorOf = (content: Content) => content.authors[0]?.name || content.authors[0]?.steamId || 'Unknown'
</script>

<template>
  <div class="section">
    <form class="toolbar" @submit.prevent="load()">
      <input v-model="search" type="search" class="field own-row" placeholder="Player, prefab or shop name" aria-label="Find what players made by player, prefab or shop name" spellcheck="false" />
      <select v-model="kind" class="field" aria-label="What to show">
        <option value="">Everything</option>
        <option v-for="(names, key) in KIND_NAMES" :key="key" :value="key">{{ names[1] }}</option>
      </select>
      <button type="submit" class="button small" :disabled="isLoading">{{ isLoading ? 'Loading' : 'Refresh' }}</button>
      <span v-if="items" class="small-text extra-words" role="status">{{ plural(total, 'thing') }}</span>
    </form>

    <Notice v-if="problem && !items?.length" title="It didn’t arrive" :text="problem" />
    <p v-else-if="!items" class="block muted" role="status">Loading</p>
    <Notice v-else-if="items.length === 0" :title="search.trim() || kind ? 'Nothing matches' : 'Nobody made anything yet'" text="Painted signs, photos, recordings, sculptures, firework patterns and shop names show up here." />
    <div v-else class="scroll">
      <ul>
        <li v-for="content in items" :key="content.netId">
          <button type="button" class="creation" :aria-pressed="content.netId === detail" @click="pick(content.netId === detail ? '' : content.netId)">
            <ContentPicture class="thumb" :content="content" :url-of="urlOf" />
            <span class="line">
              <b class="ellipsis">{{ authorOf(content) }}</b>
              <span v-if="content.files.length > 1" class="tag numbers">{{ content.files.length }}</span>
            </span>
            <small class="ellipsis">{{ KIND_NAMES[content.kind][0] }}</small>
          </button>
        </li>
      </ul>
      <div v-if="items.length < total" class="more">
        <button type="button" class="button small" :disabled="isLoading" @click="load(true)">{{ isLoading ? 'Loading' : `Show more of ${number(total)}` }}</button>
        <span v-if="problem" class="small-text">{{ problem }}</span>
      </div>
    </div>

    <CreationPanel v-if="picked" :key="picked.netId" :content="picked" :url-of="urlOf" @close="pick('')" @removed="removed" @find="search = $event" />
  </div>
</template>

<style scoped>
ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: 12px;
  margin: 0;
  padding: 16px 20px;
  list-style: none;
}

.creation {
  display: block;
  width: 100%;
  padding: 6px 6px 8px;
  border-radius: var(--radius);
  text-align: left;
}

.creation:hover {
  background: var(--raised);
}

.creation[aria-pressed='true'] {
  background: var(--raised);
  box-shadow: inset 0 0 0 1px var(--line-strong);
}

.thumb {
  height: 128px;
  border-radius: var(--radius);
}

.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}

b {
  font-weight: 560;
}

small {
  display: block;
  color: var(--faint);
  font-size: 13px;
}

.more {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 20px 24px;
}

@media (max-width: 520px) {
  ul {
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    padding: 12px;
  }
}
</style>
