import type { Permission } from '../server/calls'

/** What each right lets someone do. */
export const WHAT: Record<Permission, string> = {
  console_view: 'Read the console',
  console_input: 'Run commands',
  chat_view: 'Read the chat',
  chat_input: 'Send chat messages',
  players_view: 'See players, teams and clans',
  players_ip: 'See IP addresses',
  players_inventory: 'See and move items of players',
  entities_view: 'Look up entities',
  entities_edit: 'Change and kill entities',
  permissions_view: 'See permissions',
  permissions_edit: 'Change permissions',
  profiler_view: 'See recordings',
  profiler_load: 'Open recordings',
  profiler_edit: 'Record and delete recordings',
  plugins_view: 'See plugins',
  plugins_edit: 'Load and unload plugins',
  map_view: 'See the map',
  map_entities: 'See players on the map',
  map_terrain: 'See the 3D terrain',
  map_data: 'See what stands on the 3D map',
  draw_ui: 'Show interfaces from the Layout Designer',
  content_view: 'See signs, photos and more that players made',
  content_edit: 'Remove what players made',
}

export const GROUPS: { label: string; names: Permission[] }[] = [
  { label: 'Console', names: ['console_view', 'console_input'] },
  { label: 'Chat', names: ['chat_view', 'chat_input'] },
  { label: 'Players', names: ['players_view', 'players_ip', 'players_inventory'] },
  { label: 'Map', names: ['map_view', 'map_entities', 'map_terrain', 'map_data'] },
  { label: 'Entities', names: ['entities_view', 'entities_edit'] },
  { label: 'Plugins', names: ['plugins_view', 'plugins_edit'] },
  { label: 'Permissions', names: ['permissions_view', 'permissions_edit'] },
  { label: 'What players made', names: ['content_view', 'content_edit'] },
  { label: 'Profiler', names: ['profiler_view', 'profiler_load', 'profiler_edit'] },
  { label: 'Layout Designer', names: ['draw_ui'] },
]

/** Rights that let someone get all the others. */
export const FULL_CONTROL: Permission[] = ['console_input', 'plugins_edit', 'permissions_edit']
