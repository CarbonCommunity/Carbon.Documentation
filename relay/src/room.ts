import { DurableObject } from 'cloudflare:workers'
import { groupOf, type Env } from './index'
import { isServer } from './identity'

/**
 * One server and the panels connected to it. What they send each other is encrypted between the two,
 * so all this does is pass it on. Nothing is stored, and it sleeps while nobody sends anything.
 *
 * Between the relay and the server every message starts with what it is and which panel it's about:
 *   1 byte   OPEN, DATA, CLOSE or READY
 *   4 bytes  number of the panel, little-endian
 *   the rest OPEN: the panel's IP address. DATA: the message. CLOSE: from the server, 2 bytes close code.
 *            READY: from the server, once the panel's password was right.
 */
const OPEN = 1
const DATA = 2
const CLOSE = 3
const READY = 4
const HEADER = 5

/** The panel shows a text for each of these. */
const REPLACED = 4009
const NOT_A_SERVER = 4001
const NO_SERVER = 4004
const FULL = 4029
const TOO_MUCH = 4008

/** Panels that are logged in. */
const MAX_PANELS = 16
/**
 * Panels that haven't logged in and servers that haven't proven who they are. Both take less than a second when they are real,
 * so the oldest makes room for a new one. Holding all places would take a flood from many addresses.
 */
const MAX_WAITING = 32
const MAX_WAITING_PER_ADDRESS = 3
/** Both sides cut longer messages into parts of 256 KB. */
const MAX_MESSAGE = 300 * 1024
/** How many messages can come at once, and how many a second after that. A server sends big answers in parts and a line of console to each panel. */
const PANEL_MESSAGES = { atOnce: 200, perSecond: 40 }
const SERVER_MESSAGES = { atOnce: 5_000, perSecond: 100 }

type Socket = { kind: 'refused' } | { kind: 'panel'; key: string; number: number; isReady: boolean; address: string; since: number } | { kind: 'server'; key: string; isProven: boolean; nonce: string; id: string; address: string; since: number }

const read = (socket: WebSocket) => socket.deserializeAttachment() as Socket

function frame(type: number, number: number, body: Uint8Array = new Uint8Array()) {
  const data = new Uint8Array(HEADER + body.length)
  data[0] = type
  new DataView(data.buffer).setUint32(1, number, true)
  data.set(body, HEADER)
  return data
}

/** A socket that is already closing throws on both. */
function send(socket: WebSocket, data: Uint8Array) {
  try {
    socket.send(data)
  } catch {}
}

function close(socket: WebSocket, code: number, reason: string) {
  try {
    socket.close(code, reason)
  } catch {}
}

/**
 * Says why in a message of 2 bytes first. Closing takes both sides, and a panel that waits for that can take seconds to notice.
 * Everything else a panel gets is longer.
 */
function closePanel(socket: WebSocket, code: number, reason: string) {
  const message = new Uint8Array(2)
  new DataView(message.buffer).setUint16(0, code, true)
  send(socket, message)
  close(socket, code, reason)
}

export class Room extends DurableObject<Env> {
  /**
   * How many messages each may still send. Forgotten while asleep, which is fine: that takes 10 quiet seconds.
   * By key and not by socket, because the runtime makes a new object for the same socket now and then.
   */
  private readonly allowances = new Map<string, { left: number; at: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Answered without waking up. Servers use it to notice a dead connection.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private get server() {
    return this.ctx.getWebSockets('server').find((x) => {
      const socket = read(x)
      return socket.kind === 'server' && socket.isProven && x.readyState === WebSocket.OPEN
    })
  }

  override async fetch(request: Request): Promise<Response> {
    const [, kind, id] = new URL(request.url).pathname.split('/') as [string, string, string]
    const { 0: theirs, 1: ours } = new WebSocketPair()
    const address = request.headers.get('CF-Connecting-IP') ?? ''
    if (kind === 'server') this.addServer(ours, id, address)
    else this.addPanel(ours, address)
    return new Response(null, { status: 101, webSocket: theirs })
  }

  /** Lets the oldest ones go until there is room for one more, first those from the same address. */
  private makeRoom(kind: 'server' | 'panel', address: string) {
    const waiting = this.ctx
      .getWebSockets(kind)
      .filter((x) => x.readyState === WebSocket.OPEN)
      .map((socket) => ({ socket, from: read(socket) as { isProven?: boolean; isReady?: boolean; address: string; since: number } }))
      .filter(({ from }) => !from.isProven && !from.isReady)
      .sort((a, b) => a.from.since - b.from.since)
    const same = waiting.filter(({ from }) => from.address === address)
    const leaving = new Set(same.slice(0, Math.max(0, same.length - MAX_WAITING_PER_ADDRESS + 1)))
    for (const x of waiting) {
      if (waiting.length - leaving.size < MAX_WAITING) break
      leaving.add(x)
    }
    for (const { socket } of leaving) {
      if (kind === 'server') close(socket, NOT_A_SERVER, 'Took too long')
      else closePanel(socket, TOO_MUCH, 'Took too long')
    }
  }

  private addServer(socket: WebSocket, id: string, address: string) {
    const group = groupOf(address)
    this.makeRoom('server', group)

    const nonce = crypto.getRandomValues(new Uint8Array(32))
    this.ctx.acceptWebSocket(socket, ['server'])
    socket.serializeAttachment({ kind: 'server', key: crypto.randomUUID(), isProven: false, nonce: btoa(String.fromCharCode(...nonce)), id, address: group, since: Date.now() } satisfies Socket)
    send(socket, nonce)
  }

  private get readyPanels() {
    return this.ctx.getWebSockets('panel').filter((x) => x.readyState === WebSocket.OPEN && (read(x) as { isReady: boolean }).isReady).length
  }

  private addPanel(socket: WebSocket, address: string) {
    const server = this.server
    const isFull = this.readyPanels >= MAX_PANELS
    // A browser only gets to see why once the connection was open.
    if (!server || isFull) {
      // Not accept(): the relay would have to stay awake for as long as they hold on to it.
      this.ctx.acceptWebSocket(socket, ['refused'])
      socket.serializeAttachment({ kind: 'refused' } satisfies Socket)
      if (server) closePanel(socket, FULL, 'Too many panels')
      else closePanel(socket, NO_SERVER, 'The server isn’t connected')
      return
    }
    const group = groupOf(address)
    this.makeRoom('panel', group)
    let number: number
    do number = crypto.getRandomValues(new Uint32Array(1))[0]!
    while (this.ctx.getWebSockets(String(number)).length)
    this.ctx.acceptWebSocket(socket, ['panel', String(number)])
    socket.serializeAttachment({ kind: 'panel', key: String(number), number, isReady: false, address: group, since: Date.now() } satisfies Socket)
    send(server, frame(OPEN, number, new TextEncoder().encode(address)))
  }

  override async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
    // One that ignores that it was closed can still send.
    if (socket.readyState !== WebSocket.OPEN) return
    const from = read(socket)
    if (from.kind === 'refused') return
    if (typeof message === 'string' || message.byteLength > MAX_MESSAGE) {
      close(socket, TOO_MUCH, 'Not a message the relay takes')
      return
    }
    if (!this.isAllowed(from.key, from.kind === 'panel' ? PANEL_MESSAGES : SERVER_MESSAGES)) {
      closePanel(socket, TOO_MUCH, 'Too many messages')
      return
    }
    const data = new Uint8Array(message)
    if (from.kind === 'panel') this.fromPanel(socket, from.number, data)
    else if (from.isProven) this.fromServer(socket, data)
    else await this.prove(socket, from, data)
  }

  private isAllowed(key: string, limit: typeof PANEL_MESSAGES) {
    const now = Date.now()
    const known = this.allowances.get(key) ?? { left: limit.atOnce, at: now }
    const left = Math.min(limit.atOnce, known.left + ((now - known.at) / 1000) * limit.perSecond) - 1
    this.allowances.set(key, { left, at: now })
    return left >= 0
  }

  private fromPanel(socket: WebSocket, number: number, data: Uint8Array) {
    const server = this.server
    if (server) send(server, frame(DATA, number, data))
    else closePanel(socket, NO_SERVER, 'The server isn’t connected')
  }

  private fromServer(socket: WebSocket, data: Uint8Array) {
    if (data.length < HEADER) {
      close(socket, TOO_MUCH, 'Not a message the relay takes')
      return
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const panel = this.ctx.getWebSockets(String(view.getUint32(1, true)))[0]
    if (!panel) return
    if (data[0] === DATA) send(panel, data.subarray(HEADER))
    else if (data[0] === READY) {
      if (this.readyPanels >= MAX_PANELS) closePanel(panel, FULL, 'Too many panels')
      else panel.serializeAttachment({ ...(read(panel) as Extract<Socket, { kind: 'panel' }>), isReady: true } satisfies Socket)
    }
    else if (data[0] === CLOSE) {
      const code = data.length >= HEADER + 2 ? view.getUint16(HEADER, true) : 1000
      closePanel(panel, code >= 4000 && code < 5000 ? code : 1000, '')
    }
  }

  private async prove(socket: WebSocket, from: Extract<Socket, { kind: 'server' }>, answer: Uint8Array) {
    const nonce = Uint8Array.from(atob(from.nonce), (x) => x.charCodeAt(0))
    if (!(await isServer(from.id, nonce, answer))) {
      close(socket, NOT_A_SERVER, 'The signature is wrong')
      return
    }
    // It can have gone in the meantime.
    if (socket.readyState !== WebSocket.OPEN) return
    // The newest one wins: the old connection is often dead without anyone having noticed.
    for (const old of this.ctx.getWebSockets('server')) if (old !== socket && (read(old) as { isProven: boolean }).isProven) close(old, REPLACED, 'Connected again from somewhere else')
    this.dropPanels()
    socket.serializeAttachment({ ...from, isProven: true, nonce: '' } satisfies Socket)
    send(socket, new Uint8Array([OPEN]))
  }

  /** Their encryption belongs to the connection the server just lost. */
  private dropPanels() {
    for (const panel of this.ctx.getWebSockets('panel')) closePanel(panel, 1012, 'The server reconnected')
  }

  override async webSocketClose(socket: WebSocket) {
    this.gone(socket)
  }

  override async webSocketError(socket: WebSocket) {
    this.gone(socket)
  }

  private gone(socket: WebSocket) {
    close(socket, 1000, '')
    const from = read(socket)
    if (from.kind !== 'refused') this.allowances.delete(from.key)
    if (from.kind === 'panel') {
      const server = this.server
      if (server) send(server, frame(CLOSE, from.number))
    } else if (from.kind === 'server' && from.isProven && !this.server) this.dropPanels()
  }
}
