---
layout: page
title: Control Panel
description: 'Manage your Rust server from the browser over RCon: console, chat, players, permissions, entities, plugins, profiler and map.'
sidebar: false
---

<script setup lang="ts">
    import ControlPanel from '@/components/control-panel/ControlPanel.vue'
</script>

<ClientOnly>
    <ControlPanel></ControlPanel>
</ClientOnly>
