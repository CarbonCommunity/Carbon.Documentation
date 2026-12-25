<script setup lang="ts">
import { Boxes, Flag, ListChecks, ListTree, SlidersHorizontal } from '@lucide/vue'
import { inject } from 'vue'
import { editorKey, type ToolId } from '../editor'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { TOOLS } from './tools'
import type { WindowId, Workspace } from './workspace'

/** The tools down the left side, and what opens beside them. */
const props = defineProps<{ workspace: Workspace; /** How many things would go wrong on a server, and how many are worth a look. */ bad: number; warnings: number; /** From players on a server, not done yet. */ reports: number }>()
const emit = defineEmits<{ pick: [tool: ToolId] }>()
const { tool } = inject(editorKey)!
const isOpen = (id: WindowId) => props.workspace.isSeen(id)

/** Pressed buttons would take the arrow keys and space from the map. Those who got here with Tab stay. */
function letGo(event: MouseEvent) {
  if (event.detail) (event.target as HTMLElement).closest('button')?.blur()
}
</script>

<template>
  <nav class="strip" aria-label="Tools and panels" @click="letGo">
    <div class="tools">
      <button v-for="x in TOOLS" :key="x.id" type="button" :aria-pressed="tool === x.id" :title="`${x.about} (${x.key})`" :data-tip="x.name" :data-picture="x.id" :data-guide="`tool-${x.id}`" @click="emit('pick', x.id)"><component :is="x.icon" :size="18" />{{ x.name }}</button>
    </div>
    <div class="open">
      <button type="button" title="All that is on the map (H)" data-guide="panel-objects" :aria-pressed="isOpen('objects')" @click="workspace.toggle('objects')"><ListTree :size="18" />Hierarchy</button>
      <button type="button" title="What can be placed (O)" data-guide="panel-prefabs" :aria-pressed="isOpen('prefabs')" @click="workspace.toggle('prefabs')"><Boxes :size="18" />Prefabs</button>
    </div>
    <div class="open last">
      <button v-if="HAS_NEXT_CARBON" type="button" :title="reports ? `${reports === 1 ? 'One report' : `${reports} reports`} from your server` : 'What players report on your server'" data-guide="panel-reports" :aria-pressed="isOpen('reports')" @click="workspace.toggle('reports')"><Flag :size="18" />Reports<b v-if="reports" class="mild">{{ reports > 99 ? '99+' : reports }}</b></button>
      <button type="button" :title="bad ? `${bad === 1 ? 'Something' : `${bad} things`} would go wrong on a server` : warnings ? `${warnings === 1 ? 'One thing' : `${warnings} things`} on the map to look at` : 'Finds what would go wrong on a server'" data-guide="panel-check" :aria-pressed="isOpen('check')" @click="workspace.toggle('check')"><ListChecks :size="18" />Check<b v-if="bad || warnings" :class="{ mild: !bad }">{{ (bad || warnings) > 99 ? '99+' : bad || warnings }}</b></button>
      <button type="button" title="Graphics and sound (,)" data-guide="panel-graphics" :aria-pressed="isOpen('graphics')" @click="workspace.toggle('graphics')"><SlidersHorizontal :size="18" />Settings</button>
    </div>
  </nav>
</template>
