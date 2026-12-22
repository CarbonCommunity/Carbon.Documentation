<script setup lang="ts">
import { nextTick, ref, type Component } from 'vue'
import { onWindow } from '../state/browser'
import type { MenuItem } from './menu'
import MenuList from './MenuList.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ label: string; items: MenuItem[]; icon?: Component; iconOnly?: boolean; end?: boolean }>()

const root = ref<HTMLElement | null>(null)
const button = ref<HTMLButtonElement | null>(null)
const isOpen = ref(false)
const isFromKeyboard = ref(false)
const place = ref<Record<string, string>>({})

async function toggle(e: MouseEvent) {
  isOpen.value = !isOpen.value
  if (!isOpen.value) return
  isFromKeyboard.value = e.detail === 0
  const at = button.value!.getBoundingClientRect()
  place.value = { left: `${at.left}px`, top: `${at.bottom + 4}px` }
  await nextTick()
  const box = root.value?.querySelector('.floating')?.getBoundingClientRect()
  if (!box) return
  const left = props.end ? at.right - box.width : at.left
  const isUp = at.bottom + 4 + box.height > innerHeight - 8 && at.top - box.height > 8
  place.value = { left: `${Math.max(8, Math.min(left, innerWidth - box.width - 8))}px`, top: `${isUp ? at.top - box.height - 4 : at.bottom + 4}px` }
}

function close(isBack = false) {
  isOpen.value = false
  if (isBack) button.value?.focus()
}

onWindow('pointerdown', (e) => isOpen.value && !root.value?.contains(e.target as Node) && close(), true)
onWindow('resize', () => close())
onWindow('scroll', (e) => !root.value?.contains(e.target as Node) && close(), true)
</script>

<template>
  <div ref="root" class="menu-button">
    <button ref="button" type="button" v-bind="$attrs" aria-haspopup="menu" :aria-expanded="isOpen" :aria-label="iconOnly ? label : undefined" :title="iconOnly ? label : undefined" @click="toggle">
      <component :is="icon" v-if="icon" :size="16" /><template v-if="!iconOnly">{{ label }}</template>
    </button>
    <div v-if="isOpen" class="floating" :style="place">
      <MenuList :items="items" :label="label" :is-focused="isFromKeyboard" @close="close" />
    </div>
  </div>
</template>

<style scoped>
.menu-button {
  display: inline-flex;
  flex: none;
}

.floating {
  position: fixed;
  z-index: 60;
}
</style>
