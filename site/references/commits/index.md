---
title: Commits
layout: wide
description: Every change to Carbon, Carbon.Native and Carbon.Profiler, on every branch.
---

<script setup>
import { defineAsyncComponent } from 'vue'
const CommitLog = defineAsyncComponent(() => import('@/reference/commits/CommitLog.vue'))
</script>

# Commits

Every change to [Carbon](https://github.com/CarbonCommunity/Carbon/commits), [Carbon.Native](https://github.com/CarbonCommunity/Carbon.Native/commits) and [Carbon.Profiler](https://github.com/CarbonCommunity/Carbon.Profiler/commits), on every branch, newest first. For a short list per version, see the [release notes](/references/release-notes/).

<ClientOnly>
  <CommitLog />
</ClientOnly>
