---
layout: page
title: Profiler Panel
description: Open a Carbon profiler recording (.cprf file) in your browser and sort it by assembly, call and memory.
sidebar: false
---

<script setup lang="ts">
    import ProfilerPanel from '@/components/profiler-panel/ProfilerPanel.vue'
</script>

<ClientOnly>
    <ProfilerPanel></ProfilerPanel>
</ClientOnly>
