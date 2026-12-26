<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import MapEditor from '@/tools/map-editor/MapEditor.vue'
import { desktop } from '../tool'

const editor = ref<InstanceType<typeof MapEditor> | null>(null)

desktop.onKeep(async () => editor.value?.keep() ?? true)
watchEffect(() => {
  if (!editor.value) return
  const { hasMap, isFree, isShared } = editor.value
  desktop.tellWork({ isInUse: hasMap, waits: isShared ? 'shared' : isFree ? '' : 'busy' })
})
</script>

<template>
  <MapEditor ref="editor" />
</template>
