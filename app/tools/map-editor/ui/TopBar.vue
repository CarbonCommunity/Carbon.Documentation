<script setup lang="ts">
import { Eye, Gamepad2, Video, Footprints, Maximize, Map as MapIcon, Menu, MessageSquare, PanelsTopLeft, Redo2, Save, Search, Undo2, Users } from '@lucide/vue'
import { inject } from 'vue'
import Rotor from '../../../shell/Rotor.vue'
import { editorKey } from '../editor'
import { desktopApp } from '../model/desktop'
import type { Workspace } from './workspace'

/** Two groups in the corners at the top: the map and its file, and how to look at it. */
defineProps<{ workspace: Workspace; isMenuOpen: boolean; isViewOpen: boolean; isCameraOpen: boolean; isWalking: boolean; isFull: boolean; isSaving: boolean; /** How much of it is written, from 0 to 1. */ savedPart: number; /** Why no copy is kept in the browser. */ keepProblem: string; /** Shown for a moment after saving. */ savedNote: string; /** How many edit this map together, or 0. */ people: number; /** How many chat messages nobody here has seen. */ unread: number; /** Null where maps can’t be tested in the game. */ testing: 'off' | 'busy' | 'on' | null }>()
const emit = defineEmits<{ menu: []; view: []; camera: []; save: [isNew: boolean]; search: []; map: []; walk: []; full: [] }>()
const { document } = inject(editorKey)!
/** The app goes to its own start page. */
const back = desktopApp() ? 'All tools' : 'Back to carbonmod.gg'

/** Pressed buttons would take the arrow keys and space from the map. Those who got here with Tab stay. */
function letGo(event: MouseEvent) {
  if (event.detail) (event.target as HTMLElement).closest('button')?.blur()
}
</script>

<template>
  <header v-if="document" class="top" @click="letGo">
    <div class="group">
      <a class="logo" href="/" :title="back" :aria-label="back"><Rotor /></a>
      <button type="button" class="menu" data-guide="menu" title="All there is to do, in one list" aria-haspopup="menu" aria-controls="main-menu" :aria-expanded="isMenuOpen" @click="emit('menu')"><Menu :size="16" /><span>Menu</span></button>
      <button type="button" class="name" title="Name, size and heights of this map (Shift M)" :aria-pressed="workspace.isSeen('map')" @click="workspace.toggle('map')"><b>{{ document.name.value }}</b><em v-if="keepProblem && !savedNote" class="unkept" role="status" title="A copy on this computer brings your map back after a crash or a closed window. Save the file so nothing is lost.">{{ keepProblem === 'room' ? 'No room for a safety copy' : 'No safety copy' }}</em><em v-else :class="{ saved: !document.isChanged.value }" role="status">{{ savedNote || (document.isChanged.value ? 'Not saved' : 'Saved') }}</em></button>
      <button type="button" class="save" data-guide="save" :class="{ waiting: document.isChanged.value }" :disabled="isSaving" title="Save the map file (Ctrl S)" @click="emit('save', $event.shiftKey)"><Save :size="15" /><span>{{ isSaving ? `Saving ${Math.round(savedPart * 100)}%` : 'Save' }}</span></button>
      <button type="button" class="back" data-guide="undo" :disabled="!document.undoName.value" :title="document.undoName.value ? `Undo: ${document.undoName.value} (Ctrl Z)` : 'Nothing to undo'" aria-label="Undo" @click="document.undo()"><Undo2 :size="16" /></button>
      <button type="button" class="back again" :disabled="!document.redoName.value" :title="document.redoName.value ? `Redo: ${document.redoName.value} (Ctrl Y)` : 'Nothing to redo'" aria-label="Redo" @click="document.redo()"><Redo2 :size="16" /></button>
    </div>
    <div class="group right">
      <button type="button" class="find" title="Search tools, settings, prefabs and places (Ctrl K)" aria-label="Search" @click="emit('search')"><Search :size="15" /><span>Search</span><kbd>Ctrl K</kbd></button>
      <button type="button" class="more" :aria-label="unread ? `Share, new messages: ${unread}` : 'Share'" :title="unread ? `New messages: ${unread}` : 'Edit this map together with others'" :aria-pressed="workspace.isSeen('share')" @click="workspace.toggle('share')"><Users :size="16" /><span>Share</span><b v-if="people">{{ people }}</b><i v-if="unread" class="unread"><MessageSquare :size="13" />{{ unread }}</i></button>
      <button v-if="testing" type="button" class="more" aria-label="Test in game" :title="testing === 'busy' ? 'The test server is busy' : testing === 'on' ? 'The test server is ready' : 'Play this map in Rust, and see your changes there'" :aria-pressed="workspace.isSeen('test')" @click="workspace.toggle('test')"><Gamepad2 :size="16" /><span>Test</span><i v-if="testing !== 'off'" class="light" :class="testing" /></button>
      <button type="button" class="more" aria-label="Map" title="The whole map, as in the game (M)" @click="emit('map')"><MapIcon :size="16" /><span>Map</span></button>
      <button type="button" class="more" data-guide="walk" aria-label="Walk" title="Walk around the map on foot (G)" :aria-pressed="isWalking" @click="emit('walk')"><Footprints :size="16" /><span>Walk</span></button>
      <button type="button" class="more" aria-label="Camera" title="How fast the camera flies and walks, the mouse and the field of view" aria-controls="camera-panel" :aria-expanded="isCameraOpen" @click="emit('camera')"><Video :size="16" /><span>Camera</span></button>
      <button type="button" data-guide="view" aria-label="View" title="What the map shows, and the time of day" aria-controls="view-panel" :aria-expanded="isViewOpen" @click="emit('view')"><Eye :size="16" /><span>View</span></button>
      <button type="button" class="more" title="Hide panels (Tab)" aria-label="Hide panels" @click="workspace.isHidden.value = true"><PanelsTopLeft :size="16" /><span>Hide panels</span></button>
      <button type="button" class="more" title="Fill the screen (F11). Ctrl W can’t close the page then" aria-label="Fullscreen" :aria-pressed="isFull" @click="emit('full')"><Maximize :size="16" /><span>Fullscreen</span></button>
    </div>
  </header>
</template>
