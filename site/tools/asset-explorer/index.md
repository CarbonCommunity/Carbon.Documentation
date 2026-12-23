---
layout: app
title: Asset Explorer
description: Look through every prefab, model, effect, animation, texture, sprite, material, sound and font in Rust, and copy the paths your plugin needs. Reads the game's files on your computer.
---

<script setup>
import { defineAsyncComponent, onMounted, ref } from 'vue'

const load = () => import('@/tools/asset-explorer/AssetExplorer.vue')
const AssetExplorer = defineAsyncComponent(load)
const isLoaded = ref(false)
onMounted(() => load().then(() => (isLoaded.value = true)))
</script>

<ClientOnly v-if="isLoaded">
<AssetExplorer />
</ClientOnly>

<div v-else class="intro prose">

# Asset Explorer

Look through everything in Rust's files: prefabs and models in 3D, effects and animations you can play, textures, materials, sounds, fonts, and the sprites a [CUI](/devs/cui) or [LUI](/devs/lui) interface can use. Every asset comes with its path, ready for your plugin.

You pick the folder Rust is installed in. The files are read on your computer and never uploaded.

<noscript>

The explorer runs in your browser and needs JavaScript.

</noscript>

</div>

<style scoped>
.intro {
  max-width: 46rem;
  margin: 0 auto;
  padding: 56px 24px;
}
</style>
