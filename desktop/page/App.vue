<script setup lang="ts">
import AppBar from './AppBar.vue'
import { PAGES } from './tool'
import UpdateNotice from './UpdateNotice.vue'

const current = PAGES.find((x) => x.path === location.pathname) ?? PAGES[0]!
document.title = current.name
</script>

<template>
  <AppBar :current="current.id" />
  <component :is="current.page" />
  <UpdateNotice />
</template>
