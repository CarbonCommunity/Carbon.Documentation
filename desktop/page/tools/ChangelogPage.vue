<script setup lang="ts">
import ChangelogGenerator from '@/tools/changelog/ChangelogGenerator.vue'
import PlainPage from '../PlainPage.vue'
import { tellInUse } from '../tool'

// The draft is saved with every letter.
tellInUse(true)
</script>

<template>
  <PlainPage title="Write release notes">
    <template #about>For people who maintain Carbon. You get one release as JSON: put it at the top of the list in <code>changelogs.json</code>. The draft is saved in the app while you type.</template>
    <ChangelogGenerator />
  </PlainPage>
</template>
