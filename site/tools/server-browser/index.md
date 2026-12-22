---
layout: page
title: Server Browser
description: Find a Rust server that runs Carbon. Filter by region, map, players, wipes and Rust version.
---

<script setup>
import { defineAsyncComponent } from 'vue'
const ServerBrowser = defineAsyncComponent(() => import('@/tools/server-browser/ServerBrowser.vue'))
</script>

# Rust servers running Carbon

Pick a server for its details, or copy the command that connects you: press F1 in Rust, paste it and press Enter.

<ClientOnly>
<ServerBrowser />
</ClientOnly>

<noscript>

The list is loaded in your browser and needs JavaScript for that.

</noscript>
