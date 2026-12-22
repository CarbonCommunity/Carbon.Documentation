<script setup lang="ts">
import { computed } from 'vue'
import type { Audience, Edition, Os } from '../lib/prefs'

/**
 * Shows its content only for the matching setup.
 * <For os="linux">, <For edition="carbon minimal">, <For audience="developer">
 */
const props = defineProps<{ os?: Os; edition?: Edition | (string & {}); audience?: Audience }>()

const classes = computed(() => [props.os, props.audience, ...(props.edition?.split(' ') ?? [])].filter(Boolean).map((name) => `for-${name}`))
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
