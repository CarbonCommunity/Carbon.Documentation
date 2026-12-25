<script setup lang="ts">
import { Footprints, Plane } from '@lucide/vue'
import { computed, inject, ref } from 'vue'
import { editorKey } from '../editor'
import SettingFields from './SettingFields.vue'
import { flying, walking } from './settings-list'

/** How the camera moves and sees, in the air and on foot, each with its own settings. */
const props = defineProps<{ isWalking?: boolean }>()
const { graphics } = inject(editorKey)!
const isOnFoot = ref(!!props.isWalking)
const group = computed(() => (isOnFoot.value ? walking(graphics) : flying(graphics)))
</script>

<template>
  <section>
    <div class="choices ways" role="group" aria-label="Which camera">
      <button type="button" :aria-pressed="!isOnFoot" @click="isOnFoot = false"><Plane /> Flying</button>
      <button type="button" :aria-pressed="isOnFoot" @click="isOnFoot = true"><Footprints /> Walking</button>
    </div>
  </section>
  <SettingFields :key="group.title" :group="group" />
</template>

<style scoped>
.map-editor .panel-body.panel-body .choices.ways {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
</style>
