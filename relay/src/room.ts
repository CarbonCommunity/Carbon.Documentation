import { DurableObject } from 'cloudflare:workers'
import type { Env } from './index'
import { isServer } from './identity'

/**
 * One server and the panels connected to it. What they send each other is encrypted between the two,
 * so all this does is pass it on. Nothing is stored, and it sleeps while nobody sends anything.
 *
 * Between the relay and the server every message starts with what it is and which panel it's about:
 *   1 byte   OPEN, DATA or CLOSE
 *   4 bytes  number of the panel, little-endian
 *   the rest OPEN: the panel's IP address. DATA: the message. CLOSE: from the server, 2 bytes close code.
 */
const OPEN = 1
const DATA = 2
const CLOSE = 3
const HEADER = 5

/** The panel shows a text for each of these. */
const REPLACED = 4009
const NOT_A_SERVER = 4001
const NO_SERVER = 4004
const FULL = 4029
const TOO_MUCH = 4008

const MAX_PANELS = 16
/** Servers that haven't proven who they are yet. */
const MAX_UNPROVEN = 4
/** Both sides cut longer messages into parts of 256 KB. */
const MAX_MESSAGE = 300 * 1024
const MAX_PER_SECOND = 200

type Socket = { kind: 'refused' } | { kind: 'panel'; number: number } | { kind: 'server'; isProven: boolean; nonce: string; id: string }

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
  /** Messages of each panel in the current second. Forgotten while asleep, which is fine. */
  private readonly counts = new Map<number, { second: number; count: number }>()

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
    if (kind === 'server') this.addServer(ours, id)
    else this.addPanel(ours, request.headers.get('CF-Connecting-IP') ?? '')
    return new Response(null, { status: 101, webSocket: theirs })
  }

  private addServer(socket: WebSocket, id: string) {
    const unproven = this.ctx.getWebSockets('server').filter((x) => !(read(x) as { isProven: boolean }).isProven)
    for (const old of unproven.slice(0, Math.max(0, unproven.length - MAX_UNPROVEN + 1))) close(old, NOT_A_SERVER, 'Took too long')

    const nonce = crypto.getRandomValues(new Uint8Array(32))
    this.ctx.acceptWebSocket(socket, ['server'])
    socket.serializeAttachment({ kind: 'server', isProven: false, nonce: btoa(String.fromCharCode(...nonce)), id } satisfies Socket)
    send(socket, nonce)
  }

  private addPanel(socket: WebSocket, address: string) {
    const server = this.server
    const isFull = this.ctx.getWebSockets('panel').filter((x) => x.readyState === WebSocket.OPEN).length >= MAX_PANELS
    // A browser only gets to see why once the connection was open.
    if (!server || isFull) {
      // Not accept(): the relay would have to stay awake for as long as they hold on to it.
      this.ctx.acceptWebSocket(socket, ['refused'])
      socket.serializeAttachment({ kind: 'refused' } satisfies Socket)
      if (server) closePanel(socket, FULL, 'Too many panels')
      else closePanel(socket, NO_SERVER, 'The server isn’t connected')
      return
    }
    let number: number
    do number = crypto.getRandomValues(new Uint32Array(1))[0]!
    while (this.ctx.getWebSockets(String(number)).length)
    this.ctx.acceptWebSocket(socket, ['panel', String(number)])
    socket.serializeAttachment({ kind: 'panel', number } satisfies Socket)
    send(server, frame(OPEN, number, new TextEncoder().encode(address)))
  }

  override async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
    const from = read(socket)
    if (from.kind === 'refused') return
    if (typeof message === 'string' || message.byteLength > MAX_MESSAGE) {
      close(socket, TOO_MUCH, 'Not a message the relay takes')
      return
    }
    const data = new Uint8Array(message)
    if (from.kind === 'panel') this.fromPanel(socket, from.number, data)
    else if (from.isProven) this.fromServer(data)
    else await this.prove(socket, from, data)
  }

  private fromPanel(socket: WebSocket, number: number, data: Uint8Array) {
    const second = Math.floor(Date.now() / 1000)
    const known = this.counts.get(number)
    const count = known?.second === second ? known.count + 1 : 1
    this.counts.set(number, { second, count })
    if (count > MAX_PER_SECOND) {
      closePanel(socket, TOO_MUCH, 'Too many messages')
      return
    }
    const server = this.server
    if (server) send(server, frame(DATA, number, data))
    else closePanel(socket, NO_SERVER, 'The server isn’t connected')
  }

  private fromServer(data: Uint8Array) {
    if (data.length < HEADER) return
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const panel = this.ctx.getWebSockets(String(view.getUint32(1, true)))[0]
    if (!panel) return
    if (data[0] === DATA) send(panel, data.subarray(HEADER))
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
    if (from.kind === 'panel') {
      this.counts.delete(from.number)
      const server = this.server
      if (server) send(server, frame(CLOSE, from.number))
    } else if (from.kind === 'server' && from.isProven && !this.ctx.getWebSockets('server').some((x) => x !== socket && (read(x) as { isProven: boolean }).isProven)) this.dropPanels()
  }
}
