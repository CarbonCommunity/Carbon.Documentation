import type { Reader, ServerConnection, Writer } from './types'

/** Every call Carbon's panel answers, with the shape of what comes back. */

function list<T>(reader: Reader, read: (reader: Reader) => T): T[] {
  const length = reader.int32()
  if (length < 0 || length > reader.remaining) throw new RangeError('The message has a list that can’t be right')
  return Array.from({ length }, () => read(reader))
}

const strings = (reader: Reader) => list(reader, (r) => r.string())

// ---------- Account ----------

/** The order they arrive in. Older servers send fewer, so new ones go last. */
export const PERMISSIONS = [
  'console_view',
  'console_input',
  'chat_view',
  'chat_input',
  'players_view',
  'players_ip',
  'players_inventory',
  'entities_view',
  'entities_edit',
  'permissions_view',
  'permissions_edit',
  'profiler_view',
  'profiler_load',
  'profiler_edit',
  'plugins_view',
  'plugins_edit',
  'map_view',
  'map_entities',
  'map_terrain',
  'map_data',
  'draw_ui',
  'content_view',
  'content_edit',
  'files_view',
  'files_edit',
  'map_reports',
] as const

export type Permission = (typeof PERMISSIONS)[number]
export type AccountPermissions = Record<Permission, boolean>

export const readPermissions = (r: Reader) => Object.fromEntries(PERMISSIONS.map((name) => [name, r.remaining > 0 && r.bool()])) as AccountPermissions
export const accountPermissions = (server: ServerConnection) => server.call('AccountPermissions', readPermissions)

/** Someone who can sign in. Only the owner sees these. */
export interface Account {
  /** Empty for accounts from before Steam, which have a password. */
  steamId: string
  name: string
  isOwner: boolean
  isConnected: boolean
  /** Browsers that are signed in, with the time they were used last in Unix seconds. */
  devices: { name: string; lastUsed: number }[]
  /** Without what its groups let it do. */
  permissions: AccountPermissions
  /** Names of the groups it is in. */
  groups: string[]
}

/** Gives its rights to every account in it. */
export interface AccountGroup {
  name: string
  permissions: AccountPermissions
}

export const noPermissions = () => Object.fromEntries(PERMISSIONS.map((x) => [x, false])) as AccountPermissions
const readRights = (r: Reader) => {
  const allowed = list(r, () => r.bool())
  return { count: allowed.length, permissions: Object.fromEntries(PERMISSIONS.map((x, i) => [x, allowed[i] ?? false])) as AccountPermissions }
}
/** Only the ones the server knows: older ones would take the rest for what comes after them. */
const writeRights = (w: Writer, permissions: AccountPermissions, available: Permission[]) => {
  w.int32(available.length)
  for (const name of available) w.bool(permissions[name])
}
const writeNames = (w: Writer, names: string[]) => {
  w.int32(names.length)
  for (const name of names) w.string(name)
}

export const accounts = (server: ServerConnection) =>
  server.call('Accounts', (reader) => {
    let count = 0
    const all = list(reader, (r): Account => {
      const [steamId, name, isOwner, isConnected] = [r.string(), r.string(), r.bool(), r.bool()]
      const devices = list(r, () => ({ name: r.string(), lastUsed: r.int32() }))
      const rights = readRights(r)
      count = rights.count
      return { steamId, name, isOwner, isConnected, devices, permissions: rights.permissions, groups: [] }
    })
    /** The rights this server has. */
    const available = PERMISSIONS.slice(0, count)
    // Servers from before there were groups end here.
    if (!reader.remaining) return { accounts: all, groups: null, available }
    const groups = list(reader, (r): AccountGroup => ({ name: r.string(), permissions: readRights(r).permissions }))
    for (const account of all) account.groups = list(reader, (r) => r.string())
    return { accounts: all, groups, available }
  })

/** Says what is wrong when the server didn't do it. */
async function changeAccount(answer: Promise<string>) {
  const problem = await answer
  if (problem) throw new Error(problem)
}
/** One that had a password, by its name, can be replaced. The password stops working then. */
export const saveAccount = (server: ServerConnection, account: Pick<Account, 'steamId' | 'name' | 'permissions'>, available: Permission[], replaces?: string) =>
  changeAccount(
    server.call('SaveAccount', (r) => r.string(), (w) => {
      w.string(account.steamId)
      w.string(account.name)
      writeRights(w, account.permissions, available)
      w.bool(replaces !== undefined)
      w.string(replaces ?? '')
    })
  )
export const removeAccount = (server: ServerConnection, { steamId, name }: Account) =>
  changeAccount(
    server.call('RemoveAccount', (r) => r.string(), (w) => {
      w.string(steamId)
      w.string(name)
    })
  )
/** Puts it in exactly these groups. */
export const setAccountGroups = (server: ServerConnection, steamId: string, groups: string[]) =>
  changeAccount(
    server.call('SetAccountGroups', (r) => r.string(), (w) => {
      w.string(steamId)
      writeNames(w, groups)
    })
  )
/** Adds a group, or changes the one with the old name. Exactly these accounts are in it afterwards. */
export const saveGroup = (server: ServerConnection, group: AccountGroup, available: Permission[], steamIds: string[], oldName = '') =>
  changeAccount(
    server.call('SaveGroup', (r) => r.string(), (w) => {
      w.string(oldName)
      w.string(group.name)
      writeRights(w, group.permissions, available)
      writeNames(w, steamIds)
    })
  )
/** Its accounts stay, without what it let them do. */
export const removeGroup = (server: ServerConnection, name: string) => changeAccount(server.call('RemoveGroup', (r) => r.string(), (w) => w.string(name)))
/** Every browser of the account has to sign in with Steam again. */
export const signOutAccount = (server: ServerConnection, steamId: string) => changeAccount(server.call('SignOutAccount', (r) => r.string(), (w) => w.string(steamId)))
/** The server forgets this browser and ends the connection. */
export const signOut = (server: ServerConnection) => server.send('SignOut')

// ---------- Server ----------

export interface ServerInfo {
  hostname: string
  maxPlayers: number
  players: number
  queued: number
  joining: number
  reservedSlots: number
  entities: number
  /** Written in the server's own language settings, so only for showing. */
  gameTime: string
  uptime: number
  map: string
  framerate: number
  /** Megabytes. */
  memory: number
  memorySystem: number
  collections: number
  /** Bytes in the last second. */
  networkIn: number
  networkOut: number
  isRestarting: boolean
  saveCreated: string
  version: number
  protocol: string
}

export const readServerInfo = (r: Reader): ServerInfo => ({
  hostname: r.string(),
  maxPlayers: r.int32(),
  players: r.int32(),
  queued: r.int32(),
  joining: r.int32(),
  reservedSlots: r.int32(),
  entities: r.int32(),
  gameTime: r.string(),
  uptime: r.int32(),
  map: r.string(),
  framerate: r.float(),
  memory: r.int32(),
  memorySystem: r.int32(),
  collections: r.int32(),
  networkIn: r.int32(),
  networkOut: r.int32(),
  isRestarting: r.bool(),
  saveCreated: r.string(),
  version: r.int32(),
  protocol: r.string(),
})

export const serverInfo = (server: ServerConnection) => server.call('ServerInfo', readServerInfo)
export const carbonInfo = (server: ServerConnection) => server.call('CarbonInfo', (r) => r.string())
export const serverDescription = (server: ServerConnection) => server.call('ServerDescription', (r) => r.string())
export const serverHeaderImage = (server: ServerConnection) => server.call('ServerHeaderImage', (r) => r.string())

// ---------- Console and chat ----------

export type LogType = 'Log' | 'Warning' | 'Error' | 'Exception' | 'Assert'

export interface LogLine {
  message: string
  type: LogType
  /** Unix seconds. */
  time: number
}

export const readLog = (r: Reader): LogLine => ({ message: r.string(), type: r.string() as LogType, time: r.int32() })

export const consoleTail = (server: ServerConnection, count: number) => server.call('ConsoleTail', (r) => list(r, readLog), (w) => w.int32(count))
/** Commands whose name has the text in it, best match first. Older servers don't have this and never answer. */
export const consoleCommands = (server: ServerConnection, text: string, max: number, timeout: number) =>
  server.call(
    'ConsoleCommands',
    (r) => list(r, () => ({ name: r.string(), help: r.string(), isVariable: r.bool() })),
    (w) => {
      w.string(text)
      w.int32(max)
    },
    timeout
  )
export const consoleInput = (server: ServerConnection, command: string) => server.send('ConsoleInput', (w) => w.string(command))

export const CHAT_CHANNELS = ['Global', 'Team', 'Server', 'Cards', 'Local', 'Clan', 'External']

export interface ChatMessage {
  channel: number
  message: string
  userId: string
  username: string
  color: string
  time: number
}

export const readChat = (r: Reader): ChatMessage => ({ channel: r.int32(), message: r.string(), userId: r.string(), username: r.string(), color: r.string(), time: r.int32() })

export const chatTail = (server: ServerConnection, count: number) => server.call('ChatTail', (r) => list(r, readChat), (w) => w.int32(count))

export const chatInput = (server: ServerConnection, message: { username: string; message: string; color: string; userId: string }) =>
  server.send('ChatInput', (w) => {
    w.string(message.username)
    w.string(message.message)
    w.string(message.color)
    w.string(message.userId || '0')
  })

// ---------- Players ----------

export interface Player {
  steamId: string
  /** The account that owns the game, when it is borrowed through family sharing. */
  ownerSteamId: string
  name: string
  /** -1 for sleepers. */
  ping: number
  /** With the port. Empty for sleepers, "hidden" when the account may not see addresses. */
  address: string
  entityId: string
  connectedSeconds: number
  violationLevel: number
  health: number
  team: { leader: string; members: string[] } | null
}

const id = (r: Reader) => r.uint64().toString()

function readPlayer(r: Reader): Player {
  const player: Player = {
    steamId: id(r),
    ownerSteamId: id(r),
    name: r.string(),
    ping: r.int32(),
    address: r.string(),
    entityId: id(r),
    connectedSeconds: r.int32(),
    violationLevel: r.float(),
    health: 0,
    team: null,
  }
  // Two numbers for levels and points that Rust no longer has.
  r.int32()
  r.int32()
  player.health = r.float()
  if (r.bool()) player.team = { leader: id(r), members: list(r, id) }
  return player
}

export const players = (server: ServerConnection) =>
  server.call('Players', (r) => ({
    // Someone who just joined can have no ping yet, which reads like a sleeper.
    online: list(r, readPlayer).map((x) => ({ ...x, ping: Math.max(0, x.ping) })),
    sleeping: list(r, readPlayer),
  }))

export interface Item {
  id: number
  shortName: string
  amount: number
  position: number
  maxCondition: number
  condition: number
  /** 0 to 1. */
  conditionLeft: number
  hasCondition: boolean
  /** Missing when the server runs a Carbon that doesn't send it. */
  details?: ItemDetails
}

export interface ItemDetails {
  id: string
  /** 0 for none. */
  skin: string
  /** The name it was given. */
  name: string
  /** What is written on it. */
  text: string
  /** The short name of what a blueprint teaches. */
  blueprint: string
  ammo: { loaded: number; capacity: number; shortName: string } | null
  /** Attachments, water and the like. */
  contents: Item[]
  /** Who made or found it, and how many. */
  ownership: { name: string; reason: string; amount: number }[]
  /** The net ID of its photo, painting or recording. 0 for none. */
  content: string
}

const readItem = (r: Reader): Item => ({
  id: r.int32(),
  shortName: r.string(),
  amount: r.int32(),
  position: r.int32(),
  maxCondition: r.float(),
  condition: r.float(),
  conditionLeft: r.float(),
  hasCondition: r.bool(),
})

const readItemDetails = (r: Reader): ItemDetails => ({
  id: id(r),
  skin: id(r),
  name: r.string(),
  text: r.string(),
  blueprint: r.string(),
  ammo: r.bool() ? { loaded: r.int32(), capacity: r.int32(), shortName: r.string() } : null,
  contents: list(r, readItem),
  ownership: list(r, (x) => ({ name: x.string(), reason: x.string(), amount: x.int32() })),
  content: id(r),
})

/** They come after the items, one for each. */
function addDetails(r: Reader, items: Item[]) {
  for (const item of items) item.details = readItemDetails(r)
}

export interface Inventory {
  /** The belt slot in hand, -1 for none. */
  activeSlot: number
  main: Item[]
  belt: Item[]
  wear: Item[]
  looting: { panel: string; items: Item[]; netId?: string; capacity?: number } | null
  /** What is in the backpack they wear, null without one. Missing when the server runs a Carbon that doesn't send it. */
  backpack?: { capacity: number; items: Item[] } | null
}

export const inventory = (server: ServerConnection, steamId: string) =>
  server.call(
    'SendPlayerInventory',
    (r): Inventory => {
      const inventory: Inventory = {
        activeSlot: r.int32(),
        main: list(r, readItem),
        belt: list(r, readItem),
        wear: list(r, readItem),
        looting: r.bool() ? { panel: r.string(), items: list(r, readItem) } : null,
      }
      // Older servers stop here.
      if (r.remaining === 0) return inventory
      const { main, belt, wear, looting } = inventory
      const backpack = r.bool() ? { capacity: r.int32(), items: list(r, readItem) } : null
      for (const items of [main, belt, wear]) addDetails(r, items)
      if (looting) {
        addDetails(r, looting.items)
        looting.netId = id(r)
        looting.capacity = r.int32()
      }
      if (backpack) addDetails(r, backpack.items)
      return { ...inventory, backpack }
    },
    (w) => w.uint64(BigInt(steamId))
  )

export interface ItemContainer {
  capacity: number
  items: Item[]
}

/** What is in a box, a corpse or a dropped bag. Older servers never answer. */
export const entityContainers = (server: ServerConnection, netId: string) =>
  server.call(
    'EntityContainers',
    (r) =>
      list(r, (x): ItemContainer => {
        const container = { capacity: x.int32(), items: list(x, readItem) }
        addDetails(x, container.items)
        return container
      }),
    (w) => w.uint64(BigInt(netId)),
    4000
  )

export const CONTAINERS = { main: 0, belt: 1, wear: 2, backpack: 3, drop: 10, delete: 11 } as const
export type Container = keyof typeof CONTAINERS

export interface Slot {
  container: Container
  position: number
}

export const moveItem = (server: ServerConnection, steamId: string, from: Slot, to: Slot) =>
  server.send('MoveInventoryItem', (w) => {
    w.uint64(BigInt(steamId))
    w.int32(CONTAINERS[from.container])
    w.int32(from.position)
    w.int32(CONTAINERS[to.container])
    w.int32(to.position)
  })

// ---------- Teams and clans ----------

/** Someone a message mentions, with where they are. */
export interface Person {
  steamId: string
  /** Empty when the server never saw them. */
  name: string
  /** Away when they aren't on the map. */
  presence: 'away' | 'sleeping' | 'online'
}

const PRESENCES = ['away', 'sleeping', 'online'] as const

/** Everyone the message before it mentions, by Steam ID. */
const readPeople = (r: Reader) => new Map(list(r, (x): [string, Person] => {
  const steamId = id(x)
  return [steamId, { steamId, name: x.string(), presence: PRESENCES[x.int32()] ?? 'away' }]
}))

export type People = ReturnType<typeof readPeople>

export interface Team {
  id: string
  /** Most teams have none. */
  name: string
  leader: string
  /** Seconds, but not longer than the server has been up. */
  age: number
  members: string[]
  invites: string[]
}

export const teams = (server: ServerConnection) =>
  server.call('Teams', (r) => ({
    maxSize: r.int32(),
    teams: list(r, (x): Team => ({ id: id(x), name: x.string(), leader: id(x), age: x.int32(), members: list(x, id), invites: list(x, id) })),
    people: readPeople(r),
  }))

/** Rust's own times of clans are in milliseconds. */
const seconds = (r: Reader) => Math.floor(Number(r.int64()) / 1000)

export interface ClanSummary {
  id: string
  name: string
  /** Like #ff8800. Empty when they never picked one. */
  color: string
  score: number
  created: number
  memberCount: number
  /** 0 for no limit. */
  maxMembers: number
  online: number
  /** Bytes, 0 for none. Another size is another logo. */
  logoSize: number
}

const colorOf = (value: number) => (value ? `#${value.toString(16).padStart(6, '0')}` : '')

const readClan = (r: Reader): ClanSummary => ({
  id: r.int64().toString(),
  name: r.string(),
  color: colorOf(r.int32()),
  score: Number(r.int64()),
  created: seconds(r),
  memberCount: r.int32(),
  maxMembers: r.int32(),
  online: r.int32(),
  logoSize: r.int32(),
})

/** The 100 with the highest score, and all others with a player on the map. */
export const clans = (server: ServerConnection) =>
  server.call(
    'Clans',
    (r) => ({ isEnabled: r.bool(), clans: list(r, (x) => ({ ...readClan(x), leaders: list(x, id) })), people: readPeople(r) }),
    undefined,
    30_000
  )

export type Clan = Awaited<ReturnType<typeof clans>>['clans'][number]

/** What a role may do, in the order it arrives in. */
export const CLAN_RIGHTS = ['motd', 'logo', 'invite', 'kick', 'promote', 'demote', 'notes', 'logs', 'score'] as const
export type ClanRight = (typeof CLAN_RIGHTS)[number]

export interface ClanRole {
  id: number
  /** 1 for leaders, who may do everything. */
  rank: number
  name: string
  rights: ClanRight[]
}

export interface ClanMember {
  steamId: string
  role: number
  joined: number
  lastSeen: number
  /** What the clan wrote about them. */
  notes: string
}

export interface ClanLog {
  time: number
  event: string
  args: string[]
}

export interface ClanScore {
  time: number
  type: number
  score: number
  multiplier: number
  steamId: string
  otherSteamId: string
}

export interface ClanDetails extends ClanSummary {
  creator: string
  motd: string
  motdTime: number
  motdAuthor: string
  roles: ClanRole[]
  members: ClanMember[]
  invites: { steamId: string; recruiter: string; time: number }[]
  /** Newest first, like the scores. */
  logs: ClanLog[]
  scores: ClanScore[]
  /** Empty when the account may not read the chat. */
  chat: { steamId: string; name: string; message: string; time: number }[]
  people: People
}

/** Null when it's gone by now. */
export const clanDetails = (server: ServerConnection, clanId: string) =>
  server.call(
    'ClanDetails',
    (r): ClanDetails | null =>
      r.bool()
        ? {
            ...readClan(r),
            creator: id(r),
            motd: r.string(),
            motdTime: seconds(r),
            motdAuthor: id(r),
            roles: list(r, (x) => ({ id: x.int32(), rank: x.int32(), name: x.string(), rights: CLAN_RIGHTS.map((right) => (x.bool() ? right : null)).filter((right) => right !== null) })),
            members: list(r, (x) => ({ steamId: id(x), role: x.int32(), joined: seconds(x), lastSeen: seconds(x), notes: x.string() })),
            invites: list(r, (x) => ({ steamId: id(x), recruiter: id(x), time: seconds(x) })),
            logs: list(r, (x) => ({ time: seconds(x), event: x.string(), args: [x.string(), x.string(), x.string(), x.string()] })),
            scores: list(r, (x) => ({ time: seconds(x), type: x.int32(), score: x.int32(), multiplier: x.int32(), steamId: id(x), otherSteamId: id(x) })),
            chat: list(r, (x) => ({ steamId: id(x), name: x.string(), message: x.string(), time: seconds(x) })),
            people: readPeople(r),
          }
        : null,
    (w) => w.int64(BigInt(clanId))
  )

/** A PNG. Null without one. */
export const clanLogo = (server: ServerConnection, clanId: string) =>
  server.call(
    'ClanLogo',
    (r) => {
      const size = r.int32()
      return size > 0 ? r.bytes(size).slice() : null
    },
    (w) => w.int64(BigInt(clanId)),
    30_000
  )

// ---------- What players made ----------

/** The order the game numbers them in. */
export const CONTENT_KINDS = ['photo', 'sign', 'recording', 'sculpture', 'firework', 'shop'] as const
export type ContentKind = (typeof CONTENT_KINDS)[number]

export interface Content {
  netId: string
  kind: ContentKind
  shortName: string
  /** Steam ID of who placed it, 0 for nobody. */
  owner: string
  position: { x: number; y: number; z: number }
  /** The name of a shop. */
  text: string
  /** Checksums of its files. Signs with several pictures leave out the empty ones. */
  files: number[]
  /** Who worked on it, the last one first. */
  authors: { steamId: string; name: string }[]
}

const readContent = (r: Reader): Content => ({
  netId: id(r),
  kind: CONTENT_KINDS[r.int32()],
  shortName: r.string(),
  owner: id(r),
  position: r.vec3(),
  text: r.string(),
  files: list(r, (x) => x.uint32()).filter((x) => x !== 0),
  authors: list(r, (x) => ({ steamId: id(x), name: x.string() })).filter((x) => x.steamId !== '0'),
})

/** Newest first. `filter` is a player, a prefab, a net ID or a part of a shop's name. */
export const searchContent = (server: ServerConnection, kinds: readonly ContentKind[], filter: string, offset: number, count: number) =>
  server.call(
    'SearchContent',
    (r) => ({ total: r.int32(), items: list(r, readContent) }),
    (w) => {
      w.int32(kinds.reduce((mask, x) => mask | (1 << CONTENT_KINDS.indexOf(x)), 0))
      w.string(filter)
      w.int32(offset)
      w.int32(count)
    }
  )

/** Null when it's gone by now. */
export const loadContent = (server: ServerConnection, netId: string, file: number) =>
  server.call(
    'LoadContent',
    (r) => {
      const size = r.int32()
      return size > 0 ? r.bytes(size).slice() : null
    },
    (w) => {
      w.uint64(BigInt(netId))
      w.uint32(file)
    },
    30_000
  )

export interface Star {
  x: number
  y: number
  /** 0 to 1 each. */
  color: [red: number, green: number, blue: number]
}

export const loadFireworkPattern = (server: ServerConnection, netId: string) =>
  server.call('LoadFireworkPattern', (r) => list(r, (x): Star => ({ x: x.float(), y: x.float(), color: triple(x) })), (w) => w.uint64(BigInt(netId)))

/** Says whether it was still there to clear. */
export const clearContent = (server: ServerConnection, netId: string) => server.call('ClearContent', (r) => r.bool(), (w) => w.uint64(BigInt(netId)))

/** Says how many things that were. */
export const clearPlayerContent = (server: ServerConnection, steamId: string) => server.call('ClearPlayerContent', (r) => r.int32(), (w) => w.uint64(BigInt(steamId)), 30_000)

// ---------- Entities ----------

export interface EntitySummary {
  netId: string
  name: string
  shortName: string
  prefabId: number
  flags: number
  position: [number, number, number]
  rotation: [number, number, number]
}

const triple = (r: Reader): [number, number, number] => [r.float(), r.float(), r.float()]

export const searchEntities = (server: ServerConnection, count: number, filter: string) =>
  server.call(
    'SearchEntities',
    (r) =>
      list(
        r,
        (x): EntitySummary => ({ netId: id(x), name: x.string(), shortName: x.string(), prefabId: x.uint32(), flags: x.int32(), position: triple(x), rotation: triple(x) })
      ),
    (w) => {
      w.int32(count)
      w.string(filter)
    }
  )

/** Which entities to look at. Everything in the world when it's empty. */
export interface EntityFilter {
  /** A Steam ID. */
  owner?: string
  /** A circle on the map, in metres. */
  area?: { x: number; z: number; radius: number }
}

const writeFilter = (w: Writer, { owner, area }: EntityFilter) => {
  w.uint64(BigInt(owner || 0))
  for (const value of [area?.x ?? 0, area?.z ?? 0, area?.radius ?? 0]) w.float(value)
}

/** A prefab that is in the world. */
export interface EntityKind {
  prefabId: number
  name: string
  shortName: string
  /** Its class in the game's code. Empty when the server doesn't say. */
  type: string
  count: number
}

/** Every prefab in the world. Older servers don't answer this. */
export const entityKinds = (server: ServerConnection, filter: EntityFilter) =>
  server.call(
    'EntityKinds',
    (r) => list(r, (x): EntityKind => ({ prefabId: x.uint32(), name: x.string(), shortName: x.string(), type: x.string(), count: x.int32() })),
    (w) => writeFilter(w, filter),
    6000
  )

export interface EntityPlace {
  netId: string
  prefabId: number
  position: [number, number, number]
  owner: string
}

/** Where the entities of some prefabs are, at most `count` of them. */
export const entityPlaces = (server: ServerConnection, filter: EntityFilter, prefabIds: number[], count: number) =>
  server.call(
    'EntityPlaces',
    (r) => ({ total: r.int32(), places: list(r, (x): EntityPlace => ({ netId: id(x), prefabId: x.uint32(), position: triple(x), owner: id(x) })) }),
    (w) => {
      writeFilter(w, filter)
      w.int32(count)
      w.int32(prefabIds.length)
      for (const prefab of prefabIds) w.uint32(prefab)
    }
  )

export interface PlayerVitals {
  displayName: string
  userId: string
  thirst: number
  maxThirst: number
  hunger: number
  maxHunger: number
  rads: number
  maxRads: number
  bleed: number
  maxBleed: number
}

export interface Entity {
  netId: string
  name: string
  shortName: string
  prefabId: number
  flags: string[]
  type: string
  position: [number, number, number]
  rotation: [number, number, number]
  owner: string
  skin: string
  parent: Entity | null
  children: Entity[]
  combat: { health: number; maxHealth: number } | null
  player: PlayerVitals | null
}

const readEntity = (r: Reader): Entity => ({
  netId: id(r),
  name: r.string(),
  shortName: r.string(),
  prefabId: r.uint32(),
  flags: strings(r)
    .map((x) => x.trim())
    .filter((x) => x && x !== '0'),
  type: r.string(),
  position: triple(r),
  rotation: triple(r),
  owner: id(r),
  skin: id(r),
  parent: r.bool() ? readEntity(r) : null,
  children: list(r, readEntity),
  combat: r.bool() ? { health: r.float(), maxHealth: r.float() } : null,
  player: r.bool()
    ? {
        displayName: r.string(),
        userId: id(r),
        thirst: r.float(),
        maxThirst: r.float(),
        hunger: r.float(),
        maxHunger: r.float(),
        rads: r.float(),
        maxRads: r.float(),
        bleed: r.float(),
        maxBleed: r.float(),
      }
    : null,
})

export const entityDetails = (server: ServerConnection, netId: string) => server.call('EntityDetails', readEntity, (w) => w.uint64(BigInt(netId)))

export type EntityEdit = Pick<Entity, 'netId' | 'owner' | 'skin' | 'position' | 'rotation' | 'combat' | 'player'>

export const saveEntity = (server: ServerConnection, entity: EntityEdit) => {
  const [PosX, PosY, PosZ] = entity.position
  const [RotX, RotY, RotZ] = entity.rotation
  const json = JSON.stringify({
    NetId: entity.netId,
    Owner: entity.owner,
    Skin: entity.skin,
    PosX,
    PosY,
    PosZ,
    RotX,
    RotY,
    RotZ,
    CombatEntity: entity.combat && { MaxHealth: entity.combat.maxHealth, Health: entity.combat.health },
    PlayerEntity: entity.player && {
      MaxThirst: entity.player.maxThirst,
      Thirst: entity.player.thirst,
      MaxHunger: entity.player.maxHunger,
      Hunger: entity.player.hunger,
      MaxRads: entity.player.maxRads,
      Rads: entity.player.rads,
      MaxBleed: entity.player.maxBleed,
      Bleed: entity.player.bleed,
    },
  })
  server.send('EntitySave', (w) => {
    w.int32(json.length)
    w.string(json)
  })
}

export const killEntity = (server: ServerConnection, netId: string) => server.send('EntityKill', (w) => w.uint64(BigInt(netId)))

// ---------- Plugins ----------

export interface Plugin {
  /** The title in [Info]. This is what unloading and details go by. */
  name: string
  /** With the extension. */
  file: string
  version: string
  author: string
  description: string
}

export interface CompileError {
  message: string
  code: string
  column: number
  line: number
}

export interface PluginList {
  loaded: Plugin[]
  /** File names without the extension. This is what loading goes by. */
  unloaded: string[]
  failed: { file: string; errors: CompileError[] }[]
}

export const readPlugins = (r: Reader): PluginList => ({
  loaded: list(r, (x) => ({ name: x.string(), file: x.string(), version: x.string(), author: x.string(), description: x.string() })),
  unloaded: strings(r),
  failed: list(r, (x) => ({ file: x.string(), errors: list(x, (e) => ({ message: e.string(), code: e.string(), column: e.int32(), line: e.int32() })) })),
})

export const plugins = (server: ServerConnection) => server.call('Plugins', readPlugins)
/** The server cuts off what is after the last dot, which can be part of the title. */
export const unloadPlugin = (server: ServerConnection, name: string) => server.send('PluginsUnload', (w) => w.string(`${name}.cs`))
export const loadPlugin = (server: ServerConnection, file: string) => server.send('PluginsLoad', (w) => w.string(file))

export interface PluginHook {
  name: string
  id: number
  time: number
  fires: number
  memory: number
  lagSpikes: number
  asyncOverloads: number
  debuggedOverloads: number
}

export interface PluginDetails {
  compileTime: number
  hookGenerationTime: number
  uptime: number
  memory: number
  hasHookOverride: boolean
  hasConditionals: boolean
  permissions: string[]
  hooks: PluginHook[]
}

export const pluginDetails = (server: ServerConnection, name: string) =>
  server.call(
    'PluginDetails',
    (r): PluginDetails => ({
      compileTime: r.int32(),
      hookGenerationTime: r.int32(),
      uptime: r.int32(),
      memory: r.int32(),
      hasHookOverride: r.bool(),
      hasConditionals: r.bool(),
      permissions: strings(r),
      hooks: list(r, (x) => ({
        name: x.string(),
        id: x.uint32(),
        time: x.float(),
        fires: x.int32(),
        memory: x.int32(),
        lagSpikes: x.int32(),
        asyncOverloads: x.int32(),
        debuggedOverloads: x.int32(),
      })),
    }),
    (w) => w.string(name)
  )

// ---------- Profiler ----------

export interface Recording {
  path: string
  name: string
  size: number
  time: number
  isValid: boolean
  protocol: number
  duration: number
  isCompared: boolean
}

export const recordings = (server: ServerConnection) =>
  server.call('ProfilesList', (r) =>
    list(
      r,
      (x): Recording => ({ path: x.string(), name: x.string(), size: Number(x.int64()), time: x.int32(), isValid: x.bool(), protocol: x.int32(), duration: x.float(), isCompared: x.bool() })
    )
  )

/** The answer holds the whole file, so it gets a long time to arrive. */
export const loadRecording = (server: ServerConnection, path: string) =>
  server.call('ProfilesLoad', (r) => ({ name: r.string(), bytes: r.bytes(r.int32()).slice() }), (w) => w.string(path), 120_000)

export const deleteRecording = (server: ServerConnection, path: string) => server.send('ProfilesDelete', (w) => w.string(path))

export interface ProfilerState {
  isRecording: boolean
  isEnabled: boolean
  hasCrashed: boolean
  duration: number
}

export const profilerState = (server: ServerConnection) =>
  server.call('ProfilesState', (r): ProfilerState => ({ isRecording: r.bool(), isEnabled: r.bool(), hasCrashed: r.bool(), duration: r.float() }))

export interface ProfileFlags {
  CallMemory: boolean
  AdvancedMemory: boolean
  Timings: boolean
  Calls: boolean
  GCEvents: boolean
  StackWalkAllocations: boolean
}

export const toggleProfiler = (server: ServerConnection, isCancel: boolean, flags: ProfileFlags) =>
  server.send('ProfilesToggle', (w) => {
    w.bool(isCancel)
    w.bool(flags.CallMemory)
    w.bool(flags.AdvancedMemory)
    w.bool(flags.Timings)
    w.bool(flags.Calls)
    w.bool(flags.GCEvents)
    w.bool(flags.StackWalkAllocations)
  })

// ---------- Map ----------

export interface MapInfo {
  width: number
  height: number
  image: Uint8Array<ArrayBuffer>
  worldSize: number
  /** 0 to 1 from the south-west corner. */
  monuments: { label: string; x: number; y: number }[]
}

export const mapInfo = (server: ServerConnection) =>
  server.call(
    'LoadMapInfo',
    (r): MapInfo => ({
      width: r.int32(),
      height: r.int32(),
      image: r.bytes(r.int32()).slice(),
      worldSize: r.uint32(),
      monuments: list(r, (x) => ({ label: x.string(), x: x.float(), y: x.float() })),
    }),
    undefined,
    60_000
  )

/** What a player reported on the map with /mapreport. Places are in Unity space. */
export interface MapReport {
  id: number
  text: string
  name: string
  steamId: string
  /** In Unix seconds. */
  time: number
  mapSize: number
  /** Map square, like F12. */
  square: string
  eyes: [number, number, number]
  direction: [number, number, number]
  /** What they looked at. Null in the sky. */
  point: [number, number, number] | null
  /** Empty for the ground. */
  prefab: string
  /** Where that prefab is in the map file. Null when it isn't from there. */
  object: [number, number, number] | null
  isDone: boolean
  doneBy: string
  doneTime: number
}

const place = (r: Reader): [number, number, number] => {
  const { x, y, z } = r.vec3()
  return [x, y, z]
}
export const readMapReport = (r: Reader): MapReport => ({
  id: r.int32(),
  text: r.string(),
  name: r.string(),
  steamId: r.string(),
  time: r.int32(),
  mapSize: r.int32(),
  square: r.string(),
  eyes: place(r),
  direction: place(r),
  point: r.bool() ? place(r) : null,
  prefab: r.string(),
  object: r.bool() ? place(r) : null,
  isDone: r.bool(),
  doneBy: r.string(),
  doneTime: r.int32(),
})
export const mapReports = (server: ServerConnection) => server.call('MapReports', (r) => list(r, readMapReport))
/** Comes back to everyone as MapReport, like new ones. */
export const finishMapReport = (server: ServerConnection, id: number, isDone: boolean) =>
  server.send('FinishMapReport', (w) => {
    w.int32(id)
    w.bool(isDone)
  })

export const MAP_ENTITY = { online: 0, sleeping: 1 } as const

export interface MapEntity {
  type: number
  netId: string
  label: string
  x: number
  y: number
}

export const mapEntities = (server: ServerConnection, types: number[]) =>
  server.call(
    'RequestMapEntities',
    (r) => ({
      entities: list(r, (x): MapEntity => ({ type: x.int32(), netId: id(x), label: x.bool() ? x.string() : '', x: x.float(), y: x.float() })),
      hour: r.float(),
    }),
    (w) => {
      w.int32(types.length)
      for (const type of types) w.int32(type)
    }
  )

// ---------- Interfaces ----------

export const addUi = (server: ServerConnection, steamId: string, json: string) =>
  server.send('AddUi', (w) => {
    w.uint64(BigInt(steamId))
    w.string(json)
  })

export const destroyUi = (server: ServerConnection, steamId: string, name: string) =>
  server.send('DestroyUi', (w) => {
    w.uint64(BigInt(steamId))
    w.string(name)
  })

// ---------- Permissions, only where the Oxide package is ----------

export interface PermissionOwner {
  name: string
  author: string
  permissions: string[]
}

export interface PermissionsMetadata {
  groups: string[]
  permissions: string[]
  plugins: PermissionOwner[]
  modules: PermissionOwner[]
}

const readOwner = (r: Reader): PermissionOwner => ({ name: r.string(), author: r.string(), permissions: strings(r) })

export const permissionsMetadata = (server: ServerConnection) =>
  server.call('GetPermissionsMetadata', (r): PermissionsMetadata => ({ groups: strings(r), permissions: strings(r), plugins: list(r, readOwner), modules: list(r, readOwner) }))

/** Includes what the group gets from its parents, with nothing to tell them apart. */
export const groupPermissions = (server: ServerConnection, group: string) => server.call('GetGroupPermissions', strings, (w) => w.string(group))

export const togglePermission = (server: ServerConnection, group: string, permission: string, owner: string) =>
  server.send('TogglePermission', (w) => {
    w.string(group)
    w.string(permission)
    w.string(owner)
  })

export interface PermissionUser {
  steamId: string
  permissions: string[]
  groups: string[]
}

export const userPermissions = (server: ServerConnection, steamId: string) =>
  server.call('GetUserMetadata', (r): PermissionUser => ({ steamId: r.string(), permissions: strings(r), groups: strings(r) }), (w) => w.string(steamId))

export const searchUsers = (server: ServerConnection, search: string) =>
  server.call('SearchUsers', (r) => list(r, (x) => ({ name: x.string(), steamId: x.string() })), (w) => w.string(search))

export const toggleUserGroup = (server: ServerConnection, steamId: string, group: string) =>
  server.send('ToggleUserGroup', (w) => {
    w.string(steamId)
    w.string(group)
  })

export const toggleUserPermission = (server: ServerConnection, steamId: string, permission: string) =>
  server.send('ToggleUserPermission', (w) => {
    w.string(steamId)
    w.string(permission)
  })
