import { Blocks, Flag, FolderTree, Gauge, Images, KeyRound, LayoutDashboard, Map, MessageSquare, Package, Settings, ShieldUser, SquareTerminal, UserRound, Users } from '@lucide/vue'
import type { Component } from 'vue'
import { lazy } from '../../lib/lazy'
import type { Permission } from '../server/calls'

export interface Section {
  id: string
  label: string
  /** Where there is little room. */
  short?: string
  icon: Component
  /** Shown when the account has one of these. */
  needs: Permission[]
  component: Component
  /** There is nothing to see or do here until the server has started. */
  needsServer?: boolean
  /** WebRCON has nothing to ask for it. */
  needsBridge?: boolean
  /** Only the owner gets to see it. */
  needsOwner?: boolean
  /** The tab number the first Control Panel remembered. */
  oldTab: number
}

export const SECTIONS: Section[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, needs: [], component: lazy(() => import('./sections/Overview.vue')), oldTab: 2 },
  { id: 'console', label: 'Console', icon: SquareTerminal, needs: ['console_view', 'console_input'], component: lazy(() => import('./sections/Console.vue')), oldTab: 0 },
  { id: 'chat', label: 'Chat', icon: MessageSquare, needs: ['chat_view', 'chat_input'], component: lazy(() => import('./sections/Chat.vue')), oldTab: 1, needsServer: true },
  { id: 'players', label: 'Players', icon: UserRound, needs: ['players_view'], component: lazy(() => import('./sections/Players.vue')), oldTab: 3, needsServer: true },
  { id: 'teams', label: 'Teams', icon: Users, needs: ['players_view'], component: lazy(() => import('./sections/Teams.vue')), oldTab: 11, needsServer: true, needsBridge: true },
  { id: 'clans', label: 'Clans', icon: Flag, needs: ['players_view'], component: lazy(() => import('./sections/Clans.vue')), oldTab: 12, needsServer: true, needsBridge: true },
  { id: 'plugins', label: 'Plugins', icon: Package, needs: ['plugins_view'], component: lazy(() => import('./sections/Plugins.vue')), oldTab: 7 },
  { id: 'permissions', label: 'Permissions', icon: KeyRound, needs: ['permissions_view'], component: lazy(() => import('./sections/Permissions.vue')), oldTab: 4 },
  { id: 'entities', label: 'Entities', icon: Blocks, needs: ['entities_view'], component: lazy(() => import('./sections/Entities.vue')), oldTab: 5, needsServer: true },
  { id: 'ugc', label: 'User Generated Content (UGC)', short: 'UGC', icon: Images, needs: ['content_view'], component: lazy(() => import('./sections/Creations.vue')), oldTab: 10, needsServer: true },
  { id: 'profiler', label: 'Profiler', icon: Gauge, needs: ['profiler_view'], component: lazy(() => import('./sections/Profiler.vue')), oldTab: 6 },
  { id: 'map', label: 'Map', icon: Map, needs: ['map_view', 'map_terrain'], component: lazy(() => import('./sections/MapSection.vue')), oldTab: 9, needsServer: true },
  { id: 'files', label: 'Files', icon: FolderTree, needs: ['files_view'], component: lazy(() => import('./sections/Files.vue')), oldTab: 14, needsBridge: true },
  { id: 'accounts', label: 'Accounts', icon: ShieldUser, needs: [], component: lazy(() => import('./sections/Accounts.vue')), oldTab: 13, needsOwner: true },
  { id: 'settings', label: 'Settings', icon: Settings, needs: [], component: lazy(() => import('./sections/Settings.vue')), oldTab: 8 },
]

const KEY = 'rcon-subtab'

/** The section that was open last, on any server. */
export const lastSection = () => SECTIONS.find((x) => String(x.oldTab) === localStorage.getItem(KEY))?.id ?? 'overview'
export const rememberSection = (section: Section) => localStorage.setItem(KEY, String(section.oldTab))
