<script setup lang="ts">
import { computed } from 'vue'
import type { ServerEntry } from '../server/servers'
import { providePanel } from './panel'
import { place } from './route'
import type { Section } from './sections'
import type { Session } from './session'

/** Hands the open server to a section. */
const props = defineProps<{ entry: ServerEntry; session: Session; section: Section }>()

providePanel(
  props.entry,
  props.session,
  computed(() => place.detail)
)
</script>

<template>
  <component :is="section.component" />
</template>
