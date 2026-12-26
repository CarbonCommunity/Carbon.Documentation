<script setup lang="ts">
import ServerBrowser from '@/tools/server-browser/ServerBrowser.vue'
import PlainPage from '../PlainPage.vue'
import { tellInUse } from '../tool'

tellInUse(true)
</script>

<template>
  <PlainPage title="Rust servers running Carbon">
    <template #about>Pick a server for its details, or copy the command that connects you: press F1 in Rust, paste it and press Enter.</template>
    <ServerBrowser />
  </PlainPage>
</template>
