<script setup lang="ts">
import { ref } from 'vue'
import MapEditor from '@/tools/map-editor/MapEditor.vue'
import UpdateNotice from './UpdateNotice.vue'

const editor = ref<InstanceType<typeof MapEditor> | null>(null)
</script>

<template>
  <MapEditor ref="editor" />
  <UpdateNotice v-if="editor" :has-map="editor.hasMap" :is-free="editor.isFree" :is-shared="editor.isShared" :keep="editor.keep" />
</template>
