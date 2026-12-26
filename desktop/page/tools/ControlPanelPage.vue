<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import ControlPanel from '@/tools/control-panel/ControlPanel.vue'
import { hasUnsavedFiles } from '@/tools/control-panel/files/store'
import { isOnline, useServers } from '@/tools/server/servers'
import { desktop } from '../tool'

const { list } = useServers()

const tell = () => desktop.tellWork({ isInUse: list.some(isOnline), waits: hasUnsavedFiles() ? 'files' : '' })
desktop.onKeep(async () => !hasUnsavedFiles())
tell()
// The open files of all servers aren't in one place that says when they change.
const timer = setInterval(tell, 1000)
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <ControlPanel />
</template>
