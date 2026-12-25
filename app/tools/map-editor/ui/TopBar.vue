<script setup lang="ts">
import { Eye, Video, Footprints, Maximize, Map as MapIcon, Menu, MessageSquare, PanelsTopLeft, Redo2, Save, Search, Undo2, Users } from '@lucide/vue'
import { inject } from 'vue'
import Rotor from '../../../shell/Rotor.vue'
import { editorKey } from '../editor'
import type { Workspace } from './workspace'

/** Two groups in the corners at the top: the map and its file, and how to look at it. */
defineProps<{ workspace: Workspace; isMenuOpen: boolean; isViewOpen: boolean; isCameraOpen: boolean; isWalking: boolean; isFull: boolean; isSaving: boolean; /** How much of it is written, from 0 to 1. */ savedPart: number; /** Why no copy is kept in the browser. */ keepProblem: string; /** Shown for a moment after saving. */ savedNote: string; /** How many edit this map together, or 0. */ people: number; /** How many chat messages nobody here has seen. */ unread: number }>()
const emit = defineEmits<{ menu: []; view: []; camera: []; save: [isNew: boolean]; search: []; map: []; walk: []; full: [] }>()
const { document } = inject(editorKey)!
/** The app has no site to go back to. */
const isOnSite = !('desktop' in window)

/** Pressed buttons would take the arrow keys and space from the map. Those who got here with Tab stay. */
function letGo(event: MouseEvent) {
  if (event.detail) (event.target as HTMLElement).closest('button')?.blur()
}
</script>

<template>
  <header v-if="document" class="top" @click="letGo">
    <div class="group">
      <a v-if="isOnSite" class="logo" href="/" title="Back to carbonmod.gg" aria-label="Back to carbonmod.gg"><Rotor /></a>
      <button type="button" class="menu" data-guide="menu" title="All there is to do, in one list" aria-haspopup="menu" aria-controls="main-menu" :aria-expanded="isMenuOpen" @click="emit('menu')"><Menu :size="16" /><span>Menu</span></button>
      <button type="button" class="name" title="Name, size and heights of this map (Shift M)" :aria-pressed="workspace.isSeen('map')" @click="workspace.toggle('map')"><b>{{ document.name.value }}</b><em v-if="keepProblem && !savedNote" class="unkept" role="status" title="A copy on this computer brings your map back after a crash or a closed window. Save the file so nothing is lost.">{{ keepProblem === 'room' ? 'No room for a safety copy' : 'No safety copy' }}</em><em v-else :class="{ saved: !document.isChanged.value }" role="status">{{ savedNote || (document.isChanged.value ? 'Not saved' : 'Saved') }}</em></button>
      <button type="button" class="save" data-guide="save" :class="{ waiting: document.isChanged.value }" :disabled="isSaving" title="Save the map file (Ctrl S)" @click="emit('save', $event.shiftKey)"><Save :size="15" /><span>{{ isSaving ? `Saving ${Math.round(savedPart * 100)}%` : 'Save' }}</span></button>
      <button type="button" class="back" data-guide="undo" :disabled="!document.undoName.value" :title="document.undoName.value ? `Undo: ${document.undoName.value} (Ctrl Z)` : 'Nothing to undo'" aria-label="Undo" @click="document.undo()"><Undo2 :size="16" /></button>
      <button type="button" class="back again" :disabled="!document.redoName.value" :title="document.redoName.value ? `Redo: ${document.redoName.value} (Ctrl Y)` : 'Nothing to redo'" aria-label="Redo" @click="document.redo()"><Redo2 :size="16" /></button>
    </div>
    <div class="group right">
      <button type="button" class="find" title="Search tools, settings, prefabs and places (Ctrl K)" aria-label="Search" @click="emit('search')"><Search :size="15" /><span>Search</span><kbd>Ctrl K</kbd></button>
      <button type="button" class="more" :aria-label="unread ? `Share, new messages: ${unread}` : 'Share'" :title="unread ? `New messages: ${unread}` : 'Edit this map together with others'" :aria-pressed="workspace.isSeen('share')" @click="workspace.toggle('share')"><Users :size="16" /><span>Share</span><b v-if="people">{{ people }}</b><i v-if="unread" class="unread"><MessageSquare :size="13" />{{ unread }}</i></button>
      <button type="button" class="more" aria-label="Map" title="The whole map, as in the game (M)" @click="emit('map')"><MapIcon :size="16" /><span>Map</span></button>
      <button type="button" class="more" data-guide="walk" aria-label="Walk" title="Walk around the map on foot (G)" :aria-pressed="isWalking" @click="emit('walk')"><Footprints :size="16" /><span>Walk</span></button>
      <button type="button" class="more" aria-label="Camera" title="How fast the camera flies and walks, the mouse and the field of view" aria-controls="camera-panel" :aria-expanded="isCameraOpen" @click="emit('camera')"><Video :size="16" /><span>Camera</span></button>
      <button type="button" data-guide="view" aria-label="View" title="What the map shows, and the time of day" aria-controls="view-panel" :aria-expanded="isViewOpen" @click="emit('view')"><Eye :size="16" /><span>View</span></button>
      <button type="button" class="more" title="Only the map, without the panels (Tab)" aria-label="Only the map" @click="workspace.isHidden.value = true"><PanelsTopLeft :size="16" /><span>Only map</span></button>
      <button type="button" class="more" title="Fill the screen (F11). Ctrl W can’t close the page then" aria-label="Fullscreen" :aria-pressed="isFull" @click="emit('full')"><Maximize :size="16" /><span>Fullscreen</span></button>
    </div>
  </header>
</template>

<style scoped>
/* Only the groups are solid. Between them the map goes on to the top. */
.top {
  position: absolute;
  z-index: 4;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
}

.group {
  display: flex;
  height: 37px;
  border-bottom: 1px solid var(--edge);
  background: var(--glass);
  backdrop-filter: var(--frost);
  pointer-events: auto;
}

.group > * {
  display: flex;
  flex: none;
  align-items: center;
  height: 36px;
  border-right: 1px solid var(--edge);
  white-space: nowrap;
}

.right > * {
  gap: 7px;
  padding: 0 11px 0 10px;
  border-right: 0;
  border-left: 1px solid var(--edge);
  color: var(--muted);
  font-weight: 560;
}

button:not(:disabled):hover,
.logo:hover {
  background: var(--hover);
}

.right > button:hover {
  color: var(--text);
}

button:focus-visible,
.logo:focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

button[aria-expanded='true'],
button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.logo {
  justify-content: center;
  width: 55px;
  color: #ff5b38;
}

.logo svg {
  width: 21px;
  height: 21px;
}

.menu {
  gap: 8px;
  padding: 0 13px 0 11px;
  font-weight: 640;
}

.name {
  gap: 10px;
  padding: 0 12px;
}

.name b {
  overflow: hidden;
  max-width: 300px;
  font-size: 13.5px;
  font-weight: 660;
  text-overflow: ellipsis;
}

.name em {
  color: var(--folder);
  font-style: normal;
}

.name .unkept {
  color: var(--warn);
}

.name .saved {
  color: var(--faint);
}

.save {
  gap: 7px;
  padding: 0 13px 0 11px;
  font-weight: 620;
}

/* Only stands out when there is something to save. */
.save.waiting {
  background: var(--ember-deep);
  color: #fff;
}

.save.waiting:not(:disabled):hover {
  background: #6b8b3b;
}

.back {
  justify-content: center;
  width: 34px;
  border-right: 0;
}

.again {
  border-right: 1px solid var(--edge);
}

.back:disabled {
  opacity: 1;
  color: #5f6157;
}

.right b {
  color: var(--text);
}

.unread {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 19px;
  padding: 0 5px;
  background: var(--ember-deep);
  color: #fff;
  font-size: 12px;
  font-style: normal;
}

.find {
  width: 167px;
  font-weight: 450;
}

kbd {
  height: 19px;
  margin-left: auto;
  padding: 0 5px;
  border: 1px solid var(--line-strong);
  background: none;
  color: var(--faint);
  font: inherit;
  font-size: 11px;
  line-height: 18px;
}

@media (max-width: 1500px) {
  .logo {
    width: 53px;
  }
}

/* Names go first when it gets tight. The tooltips have them. */
@media (max-width: 1260px) {
  .right span,
  kbd {
    display: none;
  }

  .find {
    width: auto;
  }

  .name b {
    max-width: 200px;
  }
}

@media (max-width: 719px) {
  .top {
    gap: 0;
  }

  .group:first-child {
    flex: 1;
    min-width: 0;
  }

  .logo {
    width: 40px;
  }

  .menu span,
  .save span,
  .name em,
  .more {
    display: none;
  }

  .menu,
  .save {
    padding: 0 10px;
  }

  .name {
    flex: 1;
    min-width: 0;
  }

  .again {
    border-right: 0;
  }
}
</style>
