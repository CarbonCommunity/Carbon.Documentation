<script setup lang="ts">
import { computed } from 'vue'
import { readRustText } from '../rust-text'

/** Text with Rust's color, bold and italic tags. Everything else in it stays text. */
const props = defineProps<{ text: string }>()

const parts = computed(() => readRustText(props.text))
</script>

<template>
  <span
    ><span v-for="(part, i) in parts" :key="i" :style="{ color: part.color, fontWeight: part.isBold ? 650 : undefined, fontStyle: part.isItalic ? 'italic' : undefined }">{{ part.text }}</span></span
  >
</template>
