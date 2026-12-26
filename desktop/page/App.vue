<script setup lang="ts">
import { sceneOf } from '@/lib/scenes'
import PageScene from '@/shell/PageScene.vue'
import AppBar from './AppBar.vue'
import ScreenPicker from './ScreenPicker.vue'
import { PAGES } from './tool'
import UpdateNotice from './UpdateNotice.vue'

const current = PAGES.find((x) => x.path === location.pathname) ?? PAGES[0]!
document.title = current.name
/** The same picture as on the site. The start page has the one of the page with all tools. */
const scene = sceneOf(current.id === 'home' ? '/tools/' : current.path)
</script>

<template>
  <div class="scenes" :style="{ '--scene': `url(/scenes/${scene}.webp)` }">
    <PageScene :name="scene" />
    <AppBar :current="current.id" />
    <component :is="current.page" />
  </div>
  <UpdateNotice />
  <ScreenPicker />
</template>
