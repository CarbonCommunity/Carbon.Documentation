import { effectScope, reactive, shallowReactive, shallowRef, triggerRef, watch } from 'vue'
import * as calls from '../server/calls'
import type { ServerEntry } from '../server/servers'
import type { ServerLink } from '../server/types'
import { messageOf, toast } from './toasts'

export interface LogEntry extends calls.LogLine {
  id: number
  /** A command typed here, shown between the lines it caused. */
  isInput?: boolean
  /** Not a line but the place where the server restarted. */
  isRestart?: boolean
}

export const isError = (line: calls.LogLine) => line.type === 'Error' || line.type === 'Exception' || line.type === 'Assert'

export interface ChatEntry extends calls.ChatMessage {
  id: number
}

/** One answer to ServerInfo, for the charts. */
export interface Sample {
  at: number
  framerate: number
  players: number
  entities: number
  memory: number
  networkIn: number
  networkOut: number
}

const MAX_LOGS = 3000
/** As many as a server keeps, unless its historysize is changed. */
const MAX_CHAT = 1000
const MAX_SAMPLES = 180
/** Rust prints how long is left at least once a minute. Quiet for longer means someone stopped it. */
const RESTART_QUIET = 70_000

const EMPTY = {
  permissions: null as calls.AccountPermissions | null,
  /** Goes up every time the connection comes back and the server said what is allowed. */
  visit: 0,
  problem: '',
  info: null as calls.ServerInfo | null,
  infoAt: 0,
  /** The last thing the console said about a restart, in milliseconds. */
  restart: null as { at: number; heardAt: number } | null,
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
  private hasRestarted = false
  /** The console from before the connection was lost, until the server's own history is in. */
  private logsBefore: LogEntry[] | null = null

  constructor(readonly link: ServerLink) {
    link.on('ConsoleLog', (r) => this.addLog(calls.readLog(r)))
    link.on('ChatLog', (r) => {
      this.chat.value.push({ ...calls.readChat(r), id: nextId++ })
      if (this.chat.value.length > MAX_CHAT) this.chat.value.splice(0, 100)
      triggerRef(this.chat)
    })
    link.on('Plugins', (r, isNews) => this.takePlugins(calls.readPlugins(r), isNews))
    // The owner changed what this account may do.
    link.on('AccountPermissions', (r, isNews) => isNews && (this.data.permissions = this.withFiles(calls.readPermissions(r))))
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

  /** Before files had rights of their own, only the owner could open them, and the server doesn't mention it. */
  private withFiles(permissions: calls.AccountPermissions) {
    return this.link.account?.value?.isOwner ? { ...permissions, files_view: true, files_edit: true } : permissions
  }

  /** Permissions first, then only what they allow. */
  async start() {
    this.dropMap()
    Object.assign(this.data, { ...EMPTY, info: this.data.info, infoAt: this.data.infoAt, permissions: this.data.permissions, visit: this.data.visit })
    this.logsBefore ??= this.logs.value
    this.logs.value = [...this.logsBefore]
    const firstId = nextId
    try {
      this.data.permissions = this.withFiles(await calls.accountPermissions(this.link))
      this.data.visit++
    } catch (error) {
      if (this.link.state.value.status === 'online') this.data.problem = messageOf(error)
      return
    }

    const ignore = () => {}
    const info = this.refreshInfo().catch(ignore)
    void calls.carbonInfo(this.link).then((x) => (this.data.carbon = x), ignore)
    void calls.serverDescription(this.link).then((x) => (this.data.description = x), ignore)
    void calls.serverHeaderImage(this.link).then((x) => (this.data.headerImage = x), ignore)
    if (this.can('plugins_view')) void calls.plugins(this.link).catch(ignore)
    if (this.can('chat_view')) void this.refreshChat().catch(ignore)
    if (this.can('console_view')) {
      // The info tells whether the server restarted.
      void Promise.all([calls.consoleTail(this.link, 1000), info]).then(
        ([lines]) => this.takeHistory(lines, firstId),
        () => {
          if (this.link.state.value.status === 'online') this.logsBefore = null
        }
      )
    } else {
      this.clearLogs()
    }
  }

  /** A server only remembers what it printed since it started, so the lines from before a restart stay from here. */
  private takeHistory(lines: calls.LogLine[], firstId: number) {
    const before = this.logsBefore ?? []
    // Other lines that came in meanwhile are in the history too.
    const inputs = this.logs.value.filter((x) => x.isInput && x.id >= firstId)
    let older = before.slice(0, before.findLastIndex((x) => x.isRestart) + 1)
    if (this.hasRestarted && before.length) {
      const time = lines[0]?.time ?? Math.floor(Date.now() / 1000)
      older = [...before, { message: 'Server restarted', type: 'Log', time, id: nextId++, isRestart: true }]
    }
    for (const line of lines) this.hearRestart(line, line.time * 1000)
    this.logs.value = [...older, ...[...lines, ...inputs].map((x) => ({ ...x, id: nextId++ }))].slice(-MAX_LOGS)
    this.logsBefore = null
    this.hasRestarted = false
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
    if (this.data.info && !wasBooting) {
      // Started after it was last heard from. While it starts, it doesn't say since when.
      const isNewRun = info.maxPlayers === 0 || Date.now() - info.uptime * 1000 > this.data.infoAt
      if (isNewRun) this.hasRestarted = true
    }
    this.data.info = info
    this.data.infoAt = Date.now()
    if (info.maxPlayers === 0) return
    if (wasBooting) this.catchUp()
    const { framerate, players, entities, memory, networkIn, networkOut } = info
    this.samples.push({ at: Date.now(), framerate, players, entities, memory, networkIn, networkOut })
    if (this.samples.length > MAX_SAMPLES) this.samples.shift()
  }

  private hearRestart(line: calls.LogLine, heardAt: number) {
    const seconds = /^Restarting in (\d+) seconds$/.exec(line.message.trim())?.[1]
    if (seconds) this.data.restart = { at: heardAt + Number(seconds) * 1000, heardAt }
  }

  /**
   * Seconds until the server restarts, or null. The server itself keeps saying that it restarts after someone
   * stopped the countdown, so this goes by the console.
   */
  restartsIn(now: number) {
    const { restart } = this.data
    if (!restart || now - restart.heardAt > RESTART_QUIET) return null
    return Math.max(0, Math.round((restart.at - now) / 1000))
  }

  /** Rust ends the countdown that runs when it gets a new one, and doesn't start one below zero. */
  stopRestart() {
    this.run('restart -1')
    this.data.restart = null
  }

  private addLog(line: calls.LogLine, isInput = false) {
    if (!isInput) this.hearRestart(line, Date.now())
    this.logs.value.push({ ...line, id: nextId++, isInput })
    if (this.logs.value.length > MAX_LOGS) this.logs.value.splice(0, 200)
    triggerRef(this.logs)
  }

  clearLogs() {
    this.logs.value = []
    this.logsBefore = null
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
