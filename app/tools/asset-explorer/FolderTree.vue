<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import type { Folder } from './folders'

const props = defineProps<{ folders: Folder[]; current: string }>()
defineEmits<{ pick: [path: string] }>()

const open = ref(new Set<string>())

/** The only folder there is starts open. */
watch(
  () => props.folders,
  (folders) => {
    if (folders.length === 1) open.value.add(folders[0].path)
  },
  { immediate: true }
)
/** What is around the current folder has to be open to see it. */
watch(
  () => props.current,
  (current) => {
    const visit = (folders: Folder[]) => {
      for (const x of folders) {
        if (x.path === current || !current.startsWith(x.path)) continue
        open.value.add(x.path)
        visit(x.folders)
      }
    }
    if (current) visit(props.folders)
  },
  { immediate: true }
)

const rows = computed(() => {
  const out: { folder: Folder; depth: number }[] = []
  const add = (folders: Folder[], depth: number) => {
    for (const folder of folders) {
      out.push({ folder, depth })
      if (open.value.has(folder.path)) add(folder.folders, depth + 1)
    }
  }
  add(props.folders, 0)
  return out
})

function toggle(path: string) {
  if (!open.value.delete(path)) open.value.add(path)
}
</script>

<template>
  <ul aria-label="Folders">
    <li v-for="{ folder, depth } in rows" :key="folder.path" :style="{ paddingLeft: `${depth * 13}px` }" :class="{ current: folder.path === current }">
      <button v-if="folder.folders.length" type="button" class="arrow" :aria-expanded="open.has(folder.path)" :aria-label="`Folders in ${folder.name}`" @click="toggle(folder.path)"><ChevronRight :size="14" /></button>
      <span v-else class="arrow" />
      <button type="button" class="name" :aria-current="folder.path === current ? 'true' : undefined" :title="folder.path" @click="$emit('pick', folder.path)">
        <span>{{ folder.name }}</span> <small>{{ folder.count.toLocaleString('en-US') }}</small>
      </button>
    </li>
  </ul>
</template>

<style scoped>
ul {
  padding: 0;
  list-style: none;
}

li {
  display: flex;
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 13.5px;
  /* Not drawing the ones out of sight keeps folders with thousands of others quick. */
  content-visibility: auto;
  contain-intrinsic-height: 28px;
}

li:hover {
  background: var(--surface);
  color: var(--text);
}

.current {
  background: var(--raised);
  color: var(--text);
}

.arrow {
  display: grid;
  flex: none;
  place-items: center;
  width: 22px;
  color: var(--faint);
}

.arrow svg {
  transition: transform 0.12s;
}

.arrow[aria-expanded='true'] svg {
  transform: rotate(90deg);
}

.name {
  display: flex;
  flex: 1;
  gap: 8px;
  align-items: center;
  min-width: 0;
  min-height: 28px;
  padding-right: 8px;
  text-align: left;
}

.name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

small {
  margin-left: auto;
  color: var(--faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

@media (pointer: coarse) {
  .name {
    min-height: 40px;
  }

  .arrow {
    width: 36px;
  }
}
</style>
