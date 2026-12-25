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

<style scoped>
.strip {
  position: absolute;
  z-index: 3;
  top: 37px;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  width: 55px;
  overflow: hidden auto;
  border-right: 1px solid var(--edge);
  background: var(--glass);
  backdrop-filter: var(--frost);
  scrollbar-width: none;
}

.open {
  border-top: 1px solid var(--line);
}

.last {
  margin-top: auto;
}

button {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 100%;
  height: 46px;
  color: var(--muted);
  font-size: 11.5px;
  font-weight: 540;
  line-height: 13px;
}

button:hover {
  background: var(--hover);
  color: var(--text);
}

button:focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

.tools button[aria-pressed='true'] {
  background: var(--ember-deep);
  color: #fff;
  font-weight: 640;
}

.open button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

b {
  position: absolute;
  top: 3px;
  right: 2px;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  background: #cb3520;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 15px;
}

.mild {
  background: #b8741a;
}

@media (max-width: 1500px) {
  .strip {
    width: 53px;
  }

  button {
    height: 43px;
  }
}

/* On phones along the bottom, where thumbs are. */
@media (max-width: 719px) {
  .strip {
    top: auto;
    right: 0;
    flex-direction: row;
    width: auto;
    height: 47px;
    overflow: auto hidden;
    border-top: 1px solid var(--edge);
    border-right: 0;
  }

  .tools,
  .open {
    display: flex;
    flex: none;
  }

  .open {
    border-top: 0;
    border-left: 1px solid var(--line);
  }

  .last {
    margin: 0 0 0 auto;
  }

  button {
    width: 55px;
    height: 46px;
  }
}

/* Where they don't all fit, one is cut in half, which shows that there are more. */
@media (max-width: 620px) {
  button {
    width: calc(100vw / 8.5);
  }
}

@media (max-width: 480px) {
  button {
    width: calc(100vw / 6.5);
  }
}
</style>
