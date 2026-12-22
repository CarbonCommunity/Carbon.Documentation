<script setup lang="ts">
import { computed } from 'vue'
import LuiScreen from './LuiScreen.vue'
import { SCENES, type Scene } from './ui/scenes'

/** What an example on the page looks like in game. */
const props = defineProps<{ name: keyof typeof SCENES; caption?: string }>()
const scene = computed<Scene>(() => SCENES[props.name])
</script>

<template>
  <figure class="picture">
    <LuiScreen :elements="scene.elements" :view="scene.view" :label="scene.label" />
    <figcaption v-if="caption">{{ caption }}</figcaption>
  </figure>
</template>

<style scoped>
.picture {
  max-width: 600px;
  margin-top: 20px;
}

figcaption {
  margin-top: 8px;
  color: var(--faint);
  font-size: 14px;
}
</style>
