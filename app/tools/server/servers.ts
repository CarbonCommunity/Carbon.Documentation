import { computed, effectScope, reactive, ref, shallowReactive, watch, type ComputedRef } from 'vue'
import { BridgeConnection } from './bridge'
import { readServerInfo, signOut, type ProfileFlags } from './calls'
import { RconConnection } from './rcon'
import { isServerId, RelayConnection } from './relay'
import { onSignedOut } from './steam'
import type { ConnectionState, ServerLink } from './types'

const KEY = 'rcon-servers'
const LAST_KEY = 'rcon-lastserver'

/** One saved server, in the shape the first Control Panel wrote. Older saves can miss fields. */
export interface SavedServer {
  /** Its ID when it goes through the relay. */
  Address: string
  /** For WebRCON, and for Bridge on a Carbon from before signing in with Steam. Empty otherwise. */
  Password: string
  /** Made from the server's key. Another server at the same address has another one. */
  ServerId: string
  LogsFilter: string | null
  /** Newest first. */
  CommandHistory: string[]
  AutoConnect: boolean
  WideScreen: boolean
  Secure: boolean
  /** Carbon's panel when true, RCON when false. */
  Bridge: boolean
  /** Bridge through the relay. */
  Relay: boolean
  CachedHostname: string
  /** From the last time it was online. `at` is in Unix milliseconds. */
  LastSeen: { at: number; players: number } | null
  IsConnecting: boolean
  MapSettings: { trackedTypes: number[]; showMarkers: boolean; nightMode: boolean }
  ProfileFlags: ProfileFlags
  ChatUsername: string
  ChatUserId: string
  ChatColor: string
  /** Channels switched off in the chat, by their number. */
  ChatHiddenChannels: number[]
  LastGlobalCommand: string
}

export interface ServerEntry {
  /** Lasts until the page is reloaded. */
  readonly key: number
  readonly isDemo: boolean
  readonly saved: SavedServer
  connection: ServerLink | null
}

export interface Servers {
  list: ServerEntry[]
  selected: ComputedRef<ServerEntry | null>
  select(entry: ServerEntry | null): void
  connect(entry: ServerEntry): void
  disconnect(entry: ServerEntry): void
  /** Adds a server at the end, or takes the one that is there already. A connection that is already open can come along. */
  add(saved: Partial<SavedServer>, connection?: ServerLink): ServerEntry
  /** Adds the demo server and connects to it. Nothing about it is saved. */
  addDemo(): Promise<ServerEntry>
  /** Puts a copy right below, not connected. */
  duplicate(entry: ServerEntry): ServerEntry
  remove(entry: ServerEntry): void
  move(entry: ServerEntry, by: -1 | 1): void
  /** Takes the text `exportText` gives, skips servers already in the list and returns how many came in. */
  importText(text: string): number
  exportText(hasPasswords: boolean): string
}

const FLAGS: ProfileFlags = { CallMemory: true, AdvancedMemory: true, Timings: true, Calls: true, GCEvents: true, StackWalkAllocations: true }

/** Fills in what an old save doesn't have and keeps fields it has that aren't known here. */
function complete(saved: Partial<SavedServer>): SavedServer {
  return {
    ...saved,
    Address: saved.Address ?? '',
    Password: saved.Password ?? '',
    ServerId: saved.ServerId ?? '',
    LogsFilter: saved.LogsFilter ?? null,
    CommandHistory: saved.CommandHistory ?? [],
    AutoConnect: saved.AutoConnect ?? false,
    WideScreen: saved.WideScreen ?? false,
    Secure: saved.Secure ?? false,
    Bridge: saved.Bridge ?? true,
    Relay: saved.Relay ?? false,
    CachedHostname: saved.CachedHostname ?? '',
    LastSeen: saved.LastSeen ?? null,
    IsConnecting: false,
    MapSettings: { trackedTypes: [0, 1], showMarkers: true, nightMode: false, ...saved.MapSettings },
    ProfileFlags: { ...FLAGS, ...saved.ProfileFlags },
    ChatUsername: saved.ChatUsername ?? 'SERVER',
    ChatUserId: saved.ChatUserId ?? '0',
    ChatColor: saved.ChatColor ?? '#af5',
    ChatHiddenChannels: saved.ChatHiddenChannels ?? [],
    LastGlobalCommand: saved.LastGlobalCommand ?? '',
  }
}

/** The server tells every few seconds, and each time the whole list gets saved. */
const SEEN_EVERY = 60_000

const list = reactive([]) as unknown as ServerEntry[]
const selectedKey = ref<number | null>(null)
const selected = computed(() => list.find((x) => x.key === selectedKey.value) ?? null)
/** Saving goes on when the component that asked for the list first is gone. */
const scope = effectScope(true)
let nextKey = 0
let isLoaded = false
let timer: ReturnType<typeof setTimeout> | undefined

function parse(text: string | null): Partial<SavedServer>[] {
  if (!text) return []
  const servers: unknown = JSON.parse(text)
  if (!Array.isArray(servers)) throw new TypeError('This isn’t a list of servers.')
  return servers.filter((x): x is Partial<SavedServer> => typeof x === 'object' && x !== null && typeof (x as SavedServer).Address === 'string')
}

const isSame = (a: Partial<SavedServer>, b: Partial<SavedServer>) => a.Address === b.Address && (a.Password ?? '') === (b.Password ?? '') && (a.Bridge ?? true) === (b.Bridge ?? true)

function exportText(hasPasswords: boolean) {
  const saved = list.filter((x) => !x.isDemo).map((x) => x.saved)
  return JSON.stringify(hasPasswords ? saved : saved.map((x) => ({ ...x, Password: '' })))
}

function save() {
  clearTimeout(timer)
  timer = undefined
  try {
    localStorage.setItem(KEY, exportText(true))
  } catch {
    // Private windows can refuse storage. The list then lasts until the page closes.
  }
}

function saveSoon() {
  clearTimeout(timer)
  timer = setTimeout(save, 300)
}

function create(saved: Partial<SavedServer>, isDemo = false): ServerEntry {
  // Shallow, so the connection keeps its own refs.
  const entry: ServerEntry = shallowReactive({ key: nextKey++, isDemo, saved: reactive(complete(saved)), connection: null })
  if (!isDemo) scope.run(() => watch(entry.saved, saveSoon, { deep: true }))
  return entry
}

/** Another tab changed the list. Servers that are still in it keep their connection. */
function takeOver(text: string | null) {
  let incoming: Partial<SavedServer>[]
  try {
    incoming = parse(text)
  } catch {
    return
  }
  const known = list.filter((x) => !x.isDemo)
  const next = incoming.map((saved) => {
    const index = known.findIndex((x) => isSame(x.saved, saved))
    if (index < 0) return create(saved)
    const [entry] = known.splice(index, 1)
    Object.assign(entry.saved, complete(saved))
    return entry
  })
  for (const entry of known) entry.connection?.close()
  list.splice(0, list.length, ...next, ...list.filter((x) => x.isDemo))
  clearTimeout(timer)
}

function attach(entry: ServerEntry, connection: ServerLink) {
  entry.connection = connection
  connection.on('ServerInfo', (reader) => {
    const { hostname, players, maxPlayers } = readServerInfo(reader)
    if (hostname) entry.saved.CachedHostname = hostname
    // Zero until it has started.
    if (maxPlayers && Date.now() - (entry.saved.LastSeen?.at ?? 0) > SEEN_EVERY) entry.saved.LastSeen = { at: Date.now(), players }
  })
  if (!(connection instanceof BridgeConnection)) return
  scope.run(() =>
    watch(
      connection.state,
      ({ status }) => {
        if (connection.isPasswordObsolete) entry.saved.Password = ''
        if (status === 'online' && connection.serverId) entry.saved.ServerId = connection.serverId
      },
      { immediate: true }
    )
  )
}

/** Opens a connection without putting the server in the list. */
export function openConnection(saved: Pick<SavedServer, 'Address' | 'Password' | 'Secure' | 'Bridge' | 'Relay'> & { ServerId?: string }): ServerLink {
  const target = { address: saved.Address, password: saved.Password, secure: saved.Secure, serverId: saved.ServerId }
  const connection = !saved.Bridge ? new RconConnection(target) : saved.Relay ? new RelayConnection(target) : new BridgeConnection(target)
  connection.open()
  return connection
}

function connect(entry: ServerEntry) {
  if (entry.connection) entry.connection.retry()
  else if (!entry.isDemo) attach(entry, openConnection(entry.saved))
}

function disconnect(entry: ServerEntry) {
  entry.connection?.close()
  entry.connection = null
}

/** Someone signed out of Steam on this site. Servers with a password have nothing to do with it. */
function leaveAll() {
  for (const entry of list) {
    const { connection } = entry
    if (entry.isDemo || !(connection instanceof BridgeConnection)) continue
    // It waits for Steam with a key that is gone now.
    if (stateOf(entry).status === 'signin') connection.retry()
    if (!connection.account.value) continue
    try {
      signOut(connection)
    } catch {
      // Not connected right now. Without its key this browser doesn't get in there anymore either.
    }
    // The server gets a moment to hear it.
    setTimeout(() => entry.connection === connection && disconnect(entry), 500)
  }
}

function insert(entry: ServerEntry) {
  list.push(entry)
  return entry
}

async function addDemo() {
  const existing = list.find((x) => x.isDemo)
  if (existing) return existing
  const { DemoConnection } = await import('./demo')
  const added = list.find((x) => x.isDemo)
  if (added) return added
  const entry = insert(create({ Address: 'demo', CachedHostname: 'Carbon demo server' }, true))
  const connection = new DemoConnection()
  attach(entry, connection)
  connection.open()
  return entry
}

const servers: Servers = {
  list,
  selected,
  select(entry) {
    selectedKey.value = entry?.key ?? null
    if (entry && !entry.isDemo) localStorage.setItem(LAST_KEY, entry.saved.Address)
  },
  connect,
  disconnect,
  add(saved, connection) {
    const known = list.find((x) => !x.isDemo && isSame(x.saved, saved))
    if (known) Object.assign(known.saved, saved)
    const entry = known ?? insert(create(saved))
    if (connection) {
      disconnect(entry)
      attach(entry, connection)
    }
    save()
    return entry
  },
  addDemo,
  duplicate(entry) {
    const saved = JSON.parse(JSON.stringify(entry.saved)) as SavedServer
    // The copy is often for another server, and this would refuse that one.
    saved.ServerId = ''
    saved.LastSeen = null
    saved.CachedHostname = `${nameOf(entry)} (copy)`
    const copy = create(saved)
    list.splice(list.findIndex((x) => x.key === entry.key) + 1, 0, copy)
    save()
    return copy
  },
  remove(entry) {
    disconnect(entry)
    const index = list.findIndex((x) => x.key === entry.key)
    if (index >= 0) list.splice(index, 1)
    save()
  },
  move(entry, by) {
    const index = list.findIndex((x) => x.key === entry.key)
    const other = index + by
    if (index < 0 || other < 0 || other >= list.length) return
    ;[list[index], list[other]] = [list[other], list[index]]
    save()
  },
  importText(text) {
    let count = 0
    for (const saved of parse(text)) {
      // Exported without passwords, it is still the same server.
      if (list.some((x) => !x.isDemo && isSame(x.saved, saved.Password ? saved : { ...saved, Password: x.saved.Password }))) continue
      insert(create(saved))
      count++
    }
    save()
    return count
  },
  exportText,
}

function load() {
  isLoaded = true
  try {
    for (const saved of parse(localStorage.getItem(KEY))) insert(create(saved))
  } catch {
    // Something else wrote to the key. Leaving it alone until the list changes keeps it recoverable.
  }

  const last = localStorage.getItem(LAST_KEY)
  selectedKey.value = list.find((x) => x.saved.Address === last)?.key ?? null
  for (const entry of list) if (entry.saved.AutoConnect) connect(entry)

  onSignedOut(leaveAll)
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) takeOver(event.newValue)
  })
  window.addEventListener('pagehide', () => {
    if (timer) save()
  })
}

/** Only what is saved, for a list to pick from. Nothing connects, and changes to it aren't kept. */
export function savedServers(): ServerEntry[] {
  try {
    return parse(localStorage.getItem(KEY)).map((saved, key) => ({ key, isDemo: false, saved: complete(saved), connection: null }))
  } catch {
    return []
  }
}

/** The saved servers and their connections, shared by every tool on the page. Only for the browser. */
export function useServers(): Servers {
  if (!isLoaded && typeof window !== 'undefined') load()
  return servers
}

const IDLE: ConnectionState = { status: 'idle' }

export const stateOf = (entry: ServerEntry): ConnectionState => entry.connection?.state.value ?? IDLE
export const isOnline = (entry: ServerEntry) => stateOf(entry).status === 'online'
/** Waiting for a server that says nothing, but whose connection isn't closed. */
export const isSlow = (entry: ServerEntry) => entry.connection?.isSlow.value ?? false
export const nameOf = ({ saved }: ServerEntry) => saved.CachedHostname || (isServerId(saved.Address) ? '' : saved.Address) || 'Unnamed server'
