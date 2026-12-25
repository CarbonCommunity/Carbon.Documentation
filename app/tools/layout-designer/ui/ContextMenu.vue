<script setup lang="ts">
import { ArrowDownToLine, ArrowUpToLine, AlignCenter, Copy, Group, Layers, LogOut, Maximize, Pencil, Plus, Trash2, Type, Ungroup } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import { onWindow } from '../state/browser'
import { byId, childrenOf, closeContextMenu, contextMenu, isInStack, select } from '../state/document'
import { addLabel, addTabButton, addTabPage, alignSelection, bringToFront, canGroup, duplicate, fill, groupSelection, remove, reparent, requestTextEdit, sendToBack, ungroup } from '../state/edit'
import { bindingFor, comboLabel } from '../state/keybinds'
import { addItems } from './addItems'
import type { MenuItem } from './menu'
import MenuList from './MenuList.vue'

const items = computed<MenuItem[]>(() => {
  const el = contextMenu.targetId ? byId.value.get(contextMenu.targetId) : undefined
  if (!el) return [{ label: 'Add', icon: Plus, items: addItems(null) }]

  const captions = childrenOf(el.id).filter((x) => x.passthrough)
  const caption = captions.find((x) => x.type === 'text')
  const under = contextMenu.under.flatMap((id) => byId.value.get(id) ?? [])
  const grandparent = (el.parentId && byId.value.get(el.parentId)?.parentId) || null
  const list: (MenuItem | false | undefined)[] = [
    ...(el.type === 'tabs'
      ? [
          { label: 'Add a page', icon: Plus, run: () => void addTabPage(el.id) },
          { label: 'Add a tab button', icon: Plus, run: () => void addTabButton(el.id) },
        ]
      : [{ label: 'Add inside', icon: Plus, items: addItems(el.id) }]),
    el.type !== 'text' && el.type !== 'tabs' && !caption && { label: 'Add a caption', icon: Type, run: () => void addLabel(el.id) },
    caption && {
      label: 'Edit the caption',
      icon: Pencil,
      run: () => {
        select(caption.id)
        requestTextEdit()
      },
    },
    under.length > 1 && { label: 'Select what is under here', icon: Layers, items: under.map((x) => ({ label: x.name, run: () => select(x.id) })) },
    { label: 'Duplicate', icon: Copy, hint: comboLabel(bindingFor('duplicate')), isFirst: true, run: () => duplicate(el.id) },
    canGroup.value && { label: 'Group', icon: Group, hint: comboLabel(bindingFor('group')), run: groupSelection },
    el.groupId ? { label: 'Ungroup', icon: Ungroup, hint: comboLabel(bindingFor('ungroup')), run: () => ungroup(el.id) } : undefined,
    {
      label: 'Align',
      icon: AlignCenter,
      isFirst: true,
      items: [
        { label: 'Left', run: () => alignSelection('left') },
        { label: 'Middle, sideways', run: () => alignSelection('centerH') },
        { label: 'Right', run: () => alignSelection('right') },
        { label: 'Top', isFirst: true, run: () => alignSelection('top') },
        { label: 'Middle, up and down', run: () => alignSelection('centerV') },
        { label: 'Bottom', run: () => alignSelection('bottom') },
      ],
    },
    !isInStack(el) && { label: 'Fill the parent', icon: Maximize, run: () => fill(el.id, 'both') },
    { label: 'Bring to front', icon: ArrowUpToLine, run: () => bringToFront(el.id) },
    { label: 'Send to back', icon: ArrowDownToLine, run: () => sendToBack(el.id) },
    el.parentId ? { label: 'Move out of its parent', icon: LogOut, run: () => reparent(el.id, grandparent) } : undefined,
    { label: `Delete ${el.name}`, icon: Trash2, isDanger: true, isFirst: true, run: () => remove(el.id) },
    ...captions.map((x) => ({ label: `Delete ${x.name}`, icon: Trash2, isDanger: true, run: () => remove(x.id) })),
  ]
  return list.filter((x) => !!x)
})

const root = ref<HTMLElement | null>(null)
const place = ref({ left: '0px', top: '0px' })

watch(
  () => [contextMenu.open, contextMenu.x, contextMenu.y],
  async () => {
    if (!contextMenu.open) return
    place.value = { left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }
    await nextTick()
    const box = root.value!.getBoundingClientRect()
    place.value = { left: `${Math.max(8, Math.min(contextMenu.x, innerWidth - box.width - 8))}px`, top: `${Math.max(8, Math.min(contextMenu.y, innerHeight - box.height - 8))}px` }
  }
)

onWindow('pointerdown', (e) => contextMenu.open && !root.value?.contains(e.target as Node) && closeContextMenu(), true)
onWindow('resize', closeContextMenu)
</script>

<template>
  <div v-if="contextMenu.open" ref="root" class="context" :style="place" @contextmenu.prevent>
    <MenuList :key="`${contextMenu.targetId} ${contextMenu.x} ${contextMenu.y}`" :items="items" label="Element" is-focused @close="closeContextMenu" />
  </div>
</template>

<style scoped>
.context {
  position: fixed;
  z-index: 60;
}
</style>
