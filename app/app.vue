<script setup lang="ts">
import { useHead } from '#imports'
import { computed, onMounted, watch } from 'vue'
import { lazy } from './lib/lazy'
import { useData, useRoute } from './lib/page'
import { audienceOf, prefs, startPrefs } from './lib/prefs'
import { listenForPalette, palette } from './lib/palette'
import { sceneOf } from './lib/scenes'
import Outline from './shell/Outline.vue'
import PageFoot from './shell/PageFoot.vue'
import PageScene from './shell/PageScene.vue'
import Sidebar from './shell/Sidebar.vue'
import SiteFoot from './shell/SiteFoot.vue'
import TopBar from './shell/TopBar.vue'

const Palette = lazy(() => import('./shell/Palette.vue'))

const { frontmatter, page } = useData()
const route = useRoute()

const layout = computed(() => frontmatter.value.layout ?? 'doc')

/** Landing pages bring their own pictures. */
const scene = computed(() => (layout.value === 'landing' ? undefined : layout.value === 'missing' ? 'jungle' : sceneOf(route.path)))

const HOST = 'https://carbonmod.gg'
const DESCRIPTION = 'Carbon is a free modding framework for Rust servers. It runs your plugins, keeps itself up to date and comes with an in-game admin panel.'

useHead(() => {
  const { title, description } = page.value
  const { titleTemplate } = frontmatter.value
  const isMissing = layout.value === 'missing'
  return {
    title: titleTemplate ? `${title} | ${titleTemplate}` : `${title} · Carbon`,
    meta: [
      { name: 'description', content: description || DESCRIPTION },
      ...(isMissing
        ? []
        : [
            { property: 'og:title', content: title },
            { property: 'og:description', content: description || DESCRIPTION },
          ]),
    ],
    link: isMissing ? [] : [{ rel: 'canonical', href: HOST + route.path }],
  }
})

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

    <div v-if="layout === 'doc' || layout === 'wide'" class="frame" :class="layout">
      <aside class="left"><Sidebar /></aside>
      <main id="content" class="middle">
        <div class="content prose"><NuxtPage /></div>
        <PageFoot />
      </main>
      <aside v-if="layout === 'doc'" class="right"><Outline :key="route.path" /></aside>
    </div>

    <main v-else id="content" :class="{ app: layout === 'app', 'page prose': layout === 'page' }">
      <div class="content"><NuxtPage /></div>
    </main>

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

.content {
  position: relative;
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
