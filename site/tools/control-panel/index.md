---
layout: app
title: Control Panel
description: Run your Rust server from a browser. Console, chat, players, plugins, permissions, entities, files, profiler and map, connected straight to your server.
---

<script setup>
import { defineAsyncComponent, onMounted, ref } from 'vue'

const load = () => import('@/tools/control-panel/ControlPanel.vue')
const ControlPanel = defineAsyncComponent(load)
const isLoaded = ref(false)
onMounted(() => load().then(() => (isLoaded.value = true)))
</script>

<ClientOnly v-if="isLoaded">
<ControlPanel />
</ClientOnly>

<div v-else class="intro prose">

# Control Panel

Run your Rust server from here: read its console, manage players, plugins and permissions, look up entities, edit its files, record with the profiler and watch the map. Your browser connects straight to the server, so there’s nothing to install. You sign in with Steam.

The server needs Carbon with its panel turned on. [How to set it up](/owners/web-panel). Without Carbon you can still use the console, chat and player list over WebRCON.

<noscript>

The panel runs in your browser and needs JavaScript.

</noscript>

</div>

<style scoped>
.intro {
  max-width: 700px;
  margin: 0 auto;
  padding: 40px 20px;
}
</style>
