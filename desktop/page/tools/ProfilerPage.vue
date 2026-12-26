<script setup lang="ts">
import ProfilerTool from '@/tools/profiler/ProfilerTool.vue'
import PlainPage from '../PlainPage.vue'
import { tellInUse } from '../tool'

tellInUse(true)
</script>

<template>
  <PlainPage title="Which plugin slows the server down?">
    <template #about>Open a recording from Carbon’s profiler. You see how much time each plugin takes, and which of its methods take it. <a href="https://carbonmod.gg/tools/profiler-panel/#record-your-server" target="_blank">How to record your server</a></template>
    <ProfilerTool />
  </PlainPage>
</template>
