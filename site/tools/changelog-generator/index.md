---
layout: page
title: Changelog Generator
description: Write the release notes of a Carbon version and save them in the format of changelogs.json.
---

<script setup>
import { defineAsyncComponent } from 'vue'
const ChangelogGenerator = defineAsyncComponent(() => import('@/tools/changelog/ChangelogGenerator.vue'))
</script>

# Write release notes

For people who maintain Carbon. You get one release as JSON: put it at the top of the list in `changelogs.json`. The draft is saved in this browser while you type.

<ClientOnly>
<ChangelogGenerator />
</ClientOnly>

<noscript>

The editor needs JavaScript.

</noscript>
