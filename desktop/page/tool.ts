import { defineAsyncComponent } from 'vue'
import { desktopApp, type ToolId, type Work } from '@/tools/map-editor/model/desktop'

/** What each window shows, by its address. Only the code of that tool is loaded. */
export const PAGES: { id: ToolId; path: string; name: string; page: ReturnType<typeof defineAsyncComponent> }[] = [
  { id: 'home', path: '/', name: 'Carbon Tools', page: defineAsyncComponent(() => import('./tools/HomePage.vue')) },
  { id: 'map-editor', path: '/tools/map-editor/', name: 'Map Editor', page: defineAsyncComponent(() => import('./tools/MapEditorPage.vue')) },
  { id: 'control-panel', path: '/tools/control-panel/', name: 'Control Panel', page: defineAsyncComponent(() => import('./tools/ControlPanelPage.vue')) },
  { id: 'profiler', path: '/tools/profiler-panel/', name: 'Profiler', page: defineAsyncComponent(() => import('./tools/ProfilerPage.vue')) },
]

export const desktop = desktopApp()!

const NOTHING: Work = { isInUse: false, waits: '' }

/** Pages without anything to lose don't have to say more. */
export function tellNothing() {
  desktop.onKeep(async () => true)
  desktop.tellWork(NOTHING)
}
