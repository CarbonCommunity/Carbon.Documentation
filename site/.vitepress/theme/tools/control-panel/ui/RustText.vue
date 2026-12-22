<script setup lang="ts">
import { computed } from 'vue'

/** Text with Rust's color, bold and italic tags. Everything else in it stays text. */
const props = defineProps<{ text: string }>()

interface Part {
  text: string
  color?: string
  isBold: boolean
  isItalic: boolean
}

const parts = computed(() => {
  const result: Part[] = []
  const colors: string[] = []
  let [bold, italic] = [0, 0]
  for (const piece of props.text.split(/(<\/?(?:color(?:=[^<>]*)?|b|i|size(?:=[^<>]*)?)>)/i)) {
    const tag = /^<(\/?)(color|b|i|size)(?:=["']?([#\w]+)["']?)?>$/i.exec(piece)
    if (!tag) {
      if (piece) result.push({ text: piece, color: colors.at(-1), isBold: bold > 0, isItalic: italic > 0 })
      continue
    }
    const step = tag[1] ? -1 : 1
    const name = tag[2].toLowerCase()
    if (name === 'b') bold += step
    else if (name === 'i') italic += step
    else if (name === 'color') {
      if (step > 0) colors.push(tag[3] ?? 'inherit')
      else colors.pop()
    }
  }
  return result
})
</script>

<template>
  <span
    ><span v-for="(part, i) in parts" :key="i" :style="{ color: part.color, fontWeight: part.isBold ? 650 : undefined, fontStyle: part.isItalic ? 'italic' : undefined }">{{ part.text }}</span></span
  >
</template>
