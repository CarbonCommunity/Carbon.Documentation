import { effectScope, shallowReactive, shallowRef, triggerRef, watch } from 'vue'
import * as calls from '../server/calls'
import type { ServerEntry } from '../server/servers'
import type { ServerLink } from '../server/types'
import { messageOf } from './toasts'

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
  private readonly scope = effectScope(true)
  private mapRequest: Promise<void> | null = null

  constructor(readonly link: ServerLink) {
    link.on('ConsoleLog', (r) => this.addLog(calls.readLog(r)))
    link.on('ChatLog', (r) => {
      this.chat.value.push({ ...calls.readChat(r), id: nextId++ })
      if (this.chat.value.length > MAX_CHAT) this.chat.value.splice(0, 100)
      triggerRef(this.chat)
    })
    link.on('Plugins', (r) => (this.data.plugins = calls.readPlugins(r)))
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

  can(permission: calls.Permission) {
    return this.data.permissions?.[permission] ?? false
  }

  /** Permissions first, then only what they allow. */
  async start() {
    this.dropMap()
    Object.assign(this.data, { ...EMPTY, info: this.data.info, infoAt: this.data.infoAt, permissions: this.data.permissions, visit: this.data.visit })
    this.logs.value = []
    this.chat.value = []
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

  private end() {
    this.scope.stop()
    this.dropMap()
  }

  private dropMap() {
    if (this.data.map) URL.revokeObjectURL(this.data.map.url)
    this.data.map = null
    this.mapRequest = null
  }

  private takeInfo(info: calls.ServerInfo) {
    this.data.info = info
    this.data.infoAt = Date.now()
    if (info.maxPlayers === 0) return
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
    const messages = await calls.chatTail(this.link, 200)
    this.chat.value = messages.map((x) => ({ ...x, id: nextId++ }))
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
