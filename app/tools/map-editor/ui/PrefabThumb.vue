<script setup lang="ts">
import { type Component, ref, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'

/** A small picture of a prefab, with its icon until there is one. */
const props = defineProps<{ path: string; thumbnails: Thumbnails | null; icon?: Component }>()
const picture = ref<string | null>(null)
watch(() => [props.path, props.thumbnails] as const, ([path, thumbnails], _, onCleanup) => {
  picture.value = thumbnails?.known('prefab', path) ?? null
  if (picture.value || !thumbnails) return
  // Somebody typing goes past most of them.
  let cancel = () => {}
  const timer = setTimeout(async () => {
    const asked = thumbnails.ask('prefab', path, true)
    cancel = asked.cancel
    const url = await asked.url
    if (props.path === path) picture.value = url
  }, 160)
  onCleanup(() => (clearTimeout(timer), cancel()))
}, { immediate: true })
</script>

<template>
  <img v-if="picture" :src="picture" alt="" />
  <component :is="icon" v-else-if="icon" :size="14" />
</template>
