<script setup lang="ts">
import ProfilerTool from '@/tools/profiler/ProfilerTool.vue'
import { tellNothing } from '../tool'

tellNothing()
</script>

<template>
  <main>
    <h1>Which plugin slows the server down?</h1>
    <p>Open a recording from Carbon’s profiler. You see how much time each plugin takes, and which of its methods take it. <a href="https://carbonmod.gg/tools/profiler-panel/#record-your-server" target="_blank">How to record your server</a></p>
    <ProfilerTool />
  </main>
</template>

<style scoped>
main {
  max-width: 1200px;
  margin: 0 auto;
  padding: 24px 20px 48px;
}

h1 {
  font-size: 22px;
}

p {
  margin: 4px 0 18px;
  color: var(--muted);
  font-size: 14px;
}

p a {
  color: var(--text);
  text-decoration: underline;
}
</style>
