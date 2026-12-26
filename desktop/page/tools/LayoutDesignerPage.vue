<script setup lang="ts">
import { onBeforeUnmount, watchEffect } from 'vue'
import LayoutDesigner from '@/tools/layout-designer/LayoutDesigner.vue'
import { currentLayoutId } from '@/tools/layout-designer/state/document'
import { persist, start, switchLayout } from '@/tools/layout-designer/state/layouts'
import { saveState } from '@/tools/layout-designer/state/storage'
import { desktop } from '../tool'

start()

/** The start page says which layout behind the #. It goes again, so the same one can be asked for twice. */
function openAsked() {
  const id = decodeURIComponent(location.hash.replace(/^#\/?/, ''))
  if (!id) return
  history.replaceState(history.state, '', location.pathname)
  switchLayout(id)
}
openAsked()
addEventListener('hashchange', openAsked)
onBeforeUnmount(() => removeEventListener('hashchange', openAsked))

desktop.onKeep(async () => {
  if (saveState.value !== 'saved') persist()
  return saveState.value !== 'failed'
})
watchEffect(() => desktop.tellWork({ isInUse: !!currentLayoutId.value, waits: '' }))
</script>

<template>
  <LayoutDesigner />
</template>
