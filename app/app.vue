<script setup lang="ts">
import { Content, useData, useRoute } from 'vitepress'
import { computed, defineAsyncComponent, onMounted, watch } from 'vue'
import { audienceOf, prefs, startPrefs } from './lib/prefs'
import { listenForPalette, palette } from './lib/palette'
import { sceneOf } from './lib/scenes'
import Home from './home/Home.vue'
import NotFound from './shell/NotFound.vue'
import Outline from './shell/Outline.vue'
import PageFoot from './shell/PageFoot.vue'
import PageScene from './shell/PageScene.vue'
import Sidebar from './shell/Sidebar.vue'
import SiteFoot from './shell/SiteFoot.vue'
import TopBar from './shell/TopBar.vue'

const Palette = defineAsyncComponent(() => import('./shell/Palette.vue'))

const { frontmatter, page } = useData()
const route = useRoute()

/**
 * doc:  sidebar, text and outline. The default.
 * wide: sidebar and a wide column, for reference lists.
 * page: one centered column without a sidebar.
 * landing: the whole width, the page lays itself out.
 * app:  a tool that fills the window.
 */
const layout = computed(() => (page.value.isNotFound ? 'missing' : ((frontmatter.value.layout as string | undefined) ?? 'doc')))

/** Landing pages bring their own pictures. */
const scene = computed(() => (layout.value === 'landing' ? undefined : layout.value === 'missing' ? 'jungle' : sceneOf(page.value.relativePath)))

onMounted(() => {
  startPrefs()
  listenForPalette()
  watch(
    () => route.path,
    (path) => (prefs.audience = audienceOf(path) ?? prefs.audience)
  )
})
</script>

<template>
  <div class="scenes" :style="scene && { '--scene': `url(/scenes/${scene}.webp)` }">
    <a class="skip" href="#content">Skip to content</a>
    <PageScene v-if="scene" :name="scene" />
    <TopBar />

    <main v-if="layout === 'app'" id="content" class="app"><Content /></main>
    <main v-else-if="layout === 'missing'" id="content"><NotFound /></main>
    <main v-else-if="layout === 'home'" id="content"><Home /></main>
    <main v-else-if="layout === 'landing'" id="content"><Content /></main>
    <main v-else-if="layout === 'page'" id="content" class="page prose"><Content /></main>

    <div v-else class="frame" :class="layout">
      <aside class="left"><Sidebar /></aside>
      <main id="content" class="middle">
        <Content class="prose" />
        <PageFoot />
      </main>
      <aside v-if="layout === 'doc'" class="right"><Outline :key="route.path" /></aside>
    </div>

    <SiteFoot v-if="layout !== 'app'" />
    <Palette v-if="palette.isLoaded" />
  </div>
</template>

<style scoped>
.skip {
  position: fixed;
  top: 8px;
  left: 8px;
  z-index: 100;
  padding: 10px 16px;
  border-radius: var(--radius);
  background: var(--ember-deep);
  color: #fff;
  transform: translateY(-200%);
}

.skip:focus {
  transform: none;
}

.frame {
  display: grid;
  grid-template-columns: var(--sidebar) minmax(0, 1fr) var(--outline);
  gap: 56px;
  max-width: var(--frame);
  margin: 0 auto;
  padding: 0 24px;
}

.frame.wide {
  grid-template-columns: var(--sidebar) minmax(0, 1fr);
}

.left,
.right {
  position: sticky;
  top: var(--bar);
  height: calc(100dvh - var(--bar));
}

.left > *,
.right > * {
  height: 100%;
}

.left {
  border-right: 1px solid var(--line);
}

.middle {
  min-width: 0;
  padding: 44px 0 0;
}

.page {
  max-width: var(--page);
  margin: 0 auto;
  padding: 56px 24px 0;
}

.app {
  height: calc(100dvh - var(--bar));
  overflow: auto;
}

@media (max-width: 1360px) {
  .frame {
    grid-template-columns: var(--sidebar) minmax(0, 1fr);
    gap: 44px;
  }

  .right {
    display: none;
  }
}

@media (max-width: 900px) {
  .frame,
  .frame.wide {
    display: block;
    padding: 0 20px;
  }

  .left {
    display: none;
  }

  .middle {
    padding-top: 28px;
  }
}
</style>
