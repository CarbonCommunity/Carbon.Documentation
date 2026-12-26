import { defineAsyncComponent } from 'vue'
import { desktopApp, type ToolId } from '@/tools/map-editor/model/desktop'

/** What each window shows, by its address. Only the code of that tool is loaded. */
export const PAGES: { id: ToolId; path: string; name: string; page: ReturnType<typeof defineAsyncComponent> }[] = [
  { id: 'home', path: '/', name: 'Carbon Suite', page: defineAsyncComponent(() => import('./tools/HomePage.vue')) },
  { id: 'map-editor', path: '/tools/map-editor/', name: 'Map Editor', page: defineAsyncComponent(() => import('./tools/MapEditorPage.vue')) },
  { id: 'control-panel', path: '/tools/control-panel/', name: 'Control Panel', page: defineAsyncComponent(() => import('./tools/ControlPanelPage.vue')) },
  { id: 'layout-designer', path: '/tools/layout-designer/', name: 'Layout Designer', page: defineAsyncComponent(() => import('./tools/LayoutDesignerPage.vue')) },
  { id: 'asset-explorer', path: '/tools/asset-explorer/', name: 'Asset Explorer', page: defineAsyncComponent(() => import('./tools/AssetExplorerPage.vue')) },
  { id: 'profiler', path: '/tools/profiler-panel/', name: 'Profiler', page: defineAsyncComponent(() => import('./tools/ProfilerPage.vue')) },
  { id: 'server-browser', path: '/tools/server-browser/', name: 'Server Browser', page: defineAsyncComponent(() => import('./tools/ServerBrowserPage.vue')) },
  { id: 'changelog', path: '/tools/changelog-generator/', name: 'Changelog Generator', page: defineAsyncComponent(() => import('./tools/ChangelogPage.vue')) },
]

export const desktop = desktopApp()!

/** For pages without anything to lose: only whether somebody may be busy with them. */
export function tellInUse(isInUse: boolean) {
  desktop.onKeep(async () => true)
  desktop.tellWork({ isInUse, waits: '' })
}
