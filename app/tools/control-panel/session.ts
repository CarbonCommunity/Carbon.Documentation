import { effectScope, reactive, shallowReactive, shallowRef, triggerRef, watch } from 'vue'
import * as calls from '../server/calls'
import type { ServerEntry } from '../server/servers'
import type { ServerLink } from '../server/types'
import { messageOf, toast } from './toasts'

export interface LogEntry extends calls.LogLine {
  id: number
  /** A command typed here, shown between the lines it caused. */
  isInput?: boolean
}

export interface ChatEntry extends calls.ChatMessage {
  id: number
}

/** One answer to ServerInfo, for the charts. */
export interface Sample {
  at: number
  framerate: number
  players: number
  memory: number
  networkIn: number
  networkOut: number
}

const MAX_LOGS = 3000
/** As many as a server keeps, unless its historysize is changed. */
const MAX_CHAT = 1000
const MAX_SAMPLES = 180

const EMPTY = {
  permissions: null as calls.AccountPermissions | null,
  /** Goes up every time the connection comes back and the server said what is allowed. */
  visit: 0,
  problem: '',
  info: null as calls.ServerInfo | null,
  infoAt: 0,
  carbon: '',
  description: '',
  headerImage: '',
  players: null as { online: calls.Player[]; sleeping: calls.Player[] } | null,
  plugins: null as calls.PluginList | null,
  map: null as { info: calls.MapInfo; url: string } | null,
}

let nextId = 0

/** What is known about one connected server. Starts over every time the connection comes back. */
export class Session {
  readonly data = shallowReactive({ ...EMPTY })
  readonly samples = shallowReactive<Sample[]>([])
  readonly logs = shallowRef<LogEntry[]>([])
  readonly chat = shallowRef<ChatEntry[]>([])
  /** Plugin files, without the extension, that a button here is loading or unloading. Those tell how it went themselves. */
  readonly busyPlugins = reactive(new Set<string>())
  /** How often each plugin file was seen failing. */
  readonly pluginFailures = new Map<string, number>()
  private readonly scope = effectScope(true)
  private mapRequest: Promise<void> | null = null

  constructor(readonly link: ServerLink) {
    link.on('ConsoleLog', (r) => this.addLog(calls.readLog(r)))
    link.on('ChatLog', (r) => {
      this.chat.value.push({ ...calls.readChat(r), id: nextId++ })
      if (this.chat.value.length > MAX_CHAT) this.chat.value.splice(0, 100)
      triggerRef(this.chat)
    })
    link.on('Plugins', (r, isNews) => this.takePlugins(calls.readPlugins(r), isNews))
    // The owner changed what this account may do.
    link.on('AccountPermissions', (r, isNews) => isNews && (this.data.permissions = calls.readPermissions(r)))
    link.on('ServerInfo', (r) => this.takeInfo(calls.readServerInfo(r)))

    this.scope.run(() =>
      watch(
        link.state,
        (state, before) => {
          if (state.status === 'online' && before?.status !== 'online') void this.start()
          if (state.status === 'idle' && before) this.end()
        },
        { immediate: true }
      )
    )
  }

  /** The server answers with zeros until it has started. */
  get isBooting() {
    return this.data.info?.maxPlayers === 0
  }

  can(permission: calls.Permission) {
    return this.data.permissions?.[permission] ?? false
  }

  /** Permissions first, then only what they allow. */
  async start() {
    this.dropMap()
    Object.assign(this.data, { ...EMPTY, info: this.data.info, infoAt: this.data.infoAt, permissions: this.data.permissions, visit: this.data.visit })
    this.logs.value = []
    try {
      this.data.permissions = await calls.accountPermissions(this.link)
      this.data.visit++
    } catch (error) {
      if (this.link.state.value.status === 'online') this.data.problem = messageOf(error)
      return
    }

    const ignore = () => {}
    void this.refreshInfo().catch(ignore)
    void calls.carbonInfo(this.link).then((x) => (this.data.carbon = x), ignore)
    void calls.serverDescription(this.link).then((x) => (this.data.description = x), ignore)
    void calls.serverHeaderImage(this.link).then((x) => (this.data.headerImage = x), ignore)
    if (this.can('plugins_view')) void calls.plugins(this.link).catch(ignore)
    if (this.can('chat_view')) void this.refreshChat().catch(ignore)
    if (this.can('console_view')) {
      void calls.consoleTail(this.link, 1000).then((lines) => {
        // Lines that came in meanwhile are in the history too.
        const inputs = this.logs.value.filter((x) => x.isInput)
        this.logs.value = [...lines.map((x) => ({ ...x, id: nextId++ })), ...inputs]
      }, ignore)
    }
  }

  /** What the server didn't know yet, or knew only partly, while it was starting. */
  private catchUp() {
    const ignore = () => {}
    this.dropMap()
    void calls.serverDescription(this.link).then((x) => (this.data.description = x), ignore)
    void calls.serverHeaderImage(this.link).then((x) => (this.data.headerImage = x), ignore)
    if (this.can('plugins_view')) void this.refreshPlugins().catch(ignore)
    if (this.can('chat_view')) void this.refreshChat().catch(ignore)
  }

  private end() {
    this.scope.stop()
    this.dropMap()
  }

  private dropMap() {
    if (this.data.map) URL.revokeObjectURL(this.data.map.url)
    this.data.map = null
    this.mapRequest = null
  }

  /** Carbon sends the list after every load, unload and failure, without saying which plugin it was. */
  private takePlugins(list: calls.PluginList, isNews: boolean) {
    const before = this.data.plugins
    this.data.plugins = list
    if (!before) return

    const known = new Map(before.failed.map((x) => [x.file, JSON.stringify(x.errors)]))
    let failed = list.failed.filter((x) => known.get(x.file) !== JSON.stringify(x.errors)).map((x) => x.file)
    // The same list again means something failed the way it did before.
    const isRepeat = isNews && failed.length === 0 && JSON.stringify(before) === JSON.stringify(list)
    if (isRepeat) failed = list.failed.map((x) => x.file).filter((x) => this.busyPlugins.has(x) || list.failed.length === 1)
    for (const file of failed) this.pluginFailures.set(file, (this.pluginFailures.get(file) ?? 0) + 1)

    const untold = failed.filter((x) => !this.busyPlugins.has(x))
    if (untold.length > 2) toast('bad', `${untold.length} plugins didn’t compile. Their errors are under Plugins.`)
    else for (const file of untold) toast('bad', `${file} didn’t compile. Its errors are under Plugins.`)
    if (isRepeat && failed.length === 0 && list.failed.length > 1) toast('bad', 'A plugin still doesn’t compile, with the same errors as before.')
  }

  private takeInfo(info: calls.ServerInfo) {
    const wasBooting = this.isBooting
    this.data.info = info
    this.data.infoAt = Date.now()
    if (info.maxPlayers === 0) return
    if (wasBooting) this.catchUp()
    const { framerate, players, memory, networkIn, networkOut } = info
    this.samples.push({ at: Date.now(), framerate, players, memory, networkIn, networkOut })
    if (this.samples.length > MAX_SAMPLES) this.samples.shift()
  }

  private addLog(line: calls.LogLine, isInput = false) {
    this.logs.value.push({ ...line, id: nextId++, isInput })
    if (this.logs.value.length > MAX_LOGS) this.logs.value.splice(0, 200)
    triggerRef(this.logs)
  }

  clearLogs() {
    this.logs.value = []
  }

  /** The answer arrives in the console. */
  run(command: string) {
    calls.consoleInput(this.link, command)
    this.addLog({ message: command, type: 'Log', time: Math.floor(Date.now() / 1000) }, true)
  }

  refreshInfo = () => calls.serverInfo(this.link)

  async refreshPlayers() {
    this.data.players = await calls.players(this.link)
    return this.data.players
  }

  refreshPlugins = () => calls.plugins(this.link)

  async refreshChat() {
    const messages = await calls.chatTail(this.link, MAX_CHAT)
    // Older servers leave out what chat plugins sent themselves, so what arrived here before stays.
    const isIn = (seen: ChatEntry) => messages.some((x) => x.userId === seen.userId && x.channel === seen.channel && Math.abs(x.time - seen.time) <= 1)
    const missing = this.chat.value.filter((x) => !isIn(x))
    this.chat.value = [...messages.map((x) => ({ ...x, id: nextId++ })), ...missing].sort((a, b) => a.time - b.time).slice(-MAX_CHAT)
    return messages
  }

  /** The picture is large and doesn't change, so it is loaded once per connection. */
  loadMap() {
    return (this.mapRequest ??= calls.mapInfo(this.link).then(
      (info) => {
        this.data.map = { info, url: URL.createObjectURL(new Blob([info.image])) }
      },
      (error: unknown) => {
        this.mapRequest = null
        throw error
      }
    ))
  }
}

const sessions = new WeakMap<ServerLink, Session>()

/** The session of a server's connection, made when it is first needed. */
export function sessionOf(entry: ServerEntry) {
  const link = entry.connection
  if (!link) return null
  let session = sessions.get(link)
  if (!session) sessions.set(link, (session = new Session(link)))
  return session
}
