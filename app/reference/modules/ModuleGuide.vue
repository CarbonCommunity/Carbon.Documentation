<script setup lang="ts">
import { computed, type Component } from 'vue'
import { useData } from '../../lib/page'
import type { ModuleDetails } from './types'

/** Written by hand in site/modules/guides, one file for a module. A module without one still gets its page. */
const guides = import.meta.glob<Component>('../../../site/modules/guides/*.md', { eager: true, import: 'default' })

const { params } = useData()
const guide = computed(() => guides[`../../../site/modules/guides/${(params.value as ModuleDetails).slug}.md`])
</script>

<template>
  <component :is="guide" v-if="guide" />
</template>
