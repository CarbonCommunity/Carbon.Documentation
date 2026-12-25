import { PERMISSIONS, type Account, type AccountGroup, type AccountPermissions, type Permission } from '../server/calls'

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
  files_view: 'Read the files of the server, with the passwords and keys in them',
  files_edit: 'Change, make, move and delete files',
  map_reports: 'See map reports and mark them as done',
}

/** The same in fewer words, for next to the name of their group. */
export const GROUPS: { label: string; rights: Partial<Record<Permission, string>> }[] = [
  { label: 'Console', rights: { console_view: 'Read', console_input: 'Run commands' } },
  { label: 'Chat', rights: { chat_view: 'Read', chat_input: 'Send messages' } },
  { label: 'Players', rights: { players_view: 'See players, teams and clans', players_ip: 'See IP addresses', players_inventory: 'See and move items' } },
  { label: 'Map', rights: { map_view: 'See the map', map_entities: 'Players on it', map_terrain: '3D terrain', map_data: '3D objects', map_reports: 'Reports' } },
  { label: 'Entities', rights: { entities_view: 'Look up', entities_edit: 'Change and kill' } },
  { label: 'Plugins', rights: { plugins_view: 'See', plugins_edit: 'Load and unload' } },
  { label: 'Files', rights: { files_view: 'Read', files_edit: 'Change' } },
  { label: 'Permissions', rights: { permissions_view: 'See', permissions_edit: 'Change' } },
  { label: 'What players made', rights: { content_view: 'See', content_edit: 'Remove' } },
  { label: 'Profiler', rights: { profiler_view: 'See recordings', profiler_load: 'Open recordings', profiler_edit: 'Record and delete' } },
  { label: 'Layout Designer', rights: { draw_ui: 'Show interfaces' } },
]

const ALL = Object.keys(WHAT) as Permission[]

/** Starting points for an account. */
export const PRESETS: { label: string; what: string; rights: Permission[] }[] = [
  { label: 'Nothing', what: 'No rights', rights: [] },
  { label: 'Look only', what: 'Sees everything except IP addresses and files, changes nothing', rights: ALL.filter((x) => (x.endsWith('_view') && x !== 'files_view') || (x.startsWith('map_') && x !== 'map_reports')) },
  {
    label: 'Moderator',
    what: 'Console to read, chat, players and their items, map, and what players made',
    rights: ['console_view', 'chat_view', 'chat_input', 'players_view', 'players_inventory', 'map_view', 'map_entities', 'map_terrain', 'map_data', 'entities_view', 'content_view', 'content_edit'],
  },
  { label: 'Everything', what: 'Every right, which is full control of the server', rights: ALL },
]

/** Rights that let someone get all the others. */
export const FULL_CONTROL: Permission[] = ['console_input', 'plugins_edit', 'permissions_edit', 'files_edit']

/** The parts of the panel these rights are for. */
export const areasOf = (rights: AccountPermissions) => GROUPS.filter((x) => (Object.keys(x.rights) as Permission[]).some((right) => rights[right])).map((x) => x.label)
export const countOf = (rights: AccountPermissions) => PERMISSIONS.filter((x) => rights[x]).length

/** Which of these groups let an account do what. */
export function rightsFrom(names: string[], groups: AccountGroup[]) {
  const from: Partial<Record<Permission, string[]>> = {}
  for (const group of groups) {
    if (!names.includes(group.name)) continue
    for (const right of PERMISSIONS) if (group.permissions[right]) (from[right] ??= []).push(group.name)
  }
  return from
}

/** Everything an account may do, its groups included. */
export function allRights(account: Account, groups: AccountGroup[]) {
  const from = rightsFrom(account.groups, groups)
  return Object.fromEntries(PERMISSIONS.map((x) => [x, account.permissions[x] || !!from[x]])) as AccountPermissions
}
