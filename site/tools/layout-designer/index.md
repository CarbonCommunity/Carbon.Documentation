---
layout: app
title: Layout Designer
description: Draw an in-game interface for Rust in your browser and copy the C# for Carbon, Carbon Vanilla or Oxide.
---

<script setup>
import { defineAsyncComponent, ref } from 'vue'

const state = ref('loading')
const LayoutDesigner = defineAsyncComponent(() =>
  import('@/tools/layout-designer/LayoutDesigner.vue').then(
    (module) => {
      state.value = 'ready'
      return module
    },
    (error) => {
      state.value = 'failed'
      throw error
    }
  )
)
</script>

<div v-if="state !== 'ready'" class="designer-intro">

# Layout Designer

Draw an interface for Rust and take the C# for it into your plugin. Start from a window, a menu, a list or a status bar, drag things into place, and see how it holds up on other screens. The code works for Carbon, Carbon Vanilla and Oxide.

To write an interface by hand, read [how interfaces work in a plugin](/devs/cui).

<p v-if="state === 'failed'" role="alert">The designer didn’t load. Check your connection and reload the page.</p>
<ClientOnly v-else><p>Loading the designer…</p></ClientOnly>

<noscript>

The designer runs in your browser and needs JavaScript for that.

</noscript>

</div>

<ClientOnly>
<LayoutDesigner />
</ClientOnly>

<style>
.designer-intro {
  display: grid;
  gap: 16px;
  max-width: 46rem;
  margin: 0 auto;
  padding: 44px 24px;
}
</style>
