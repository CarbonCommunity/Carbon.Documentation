import { DurableObject } from 'cloudflare:workers'
import { groupOf, type Env } from './index'

/**
 * Where the editor of whoever shares a map and those of their guests find each other. They pass a few messages
 * through here to connect directly, and the map goes over that connection, never through here.
 * What they send is encrypted with a key from the invite link. Nothing is stored.
 *
 * Between here and the host every message starts like the ones of a server in room.ts:
 *   1 byte   OPEN, DATA or CLOSE
 *   4 bytes  number of the guest, little-endian
 *   the rest DATA: the message
 * Guests send and get just the message. One of 2 bytes says why they are about to be disconnected.
 */
const OPEN = 1
const DATA = 2
const CLOSE = 3
const HEADER = 5

const REPLACED = 4009
const NO_HOST = 4004
const FULL = 4029
const TOO_MUCH = 4008

/** Guests that are still connecting. Once they have, they leave. */
const MAX_GUESTS = 16
/** An offer or an answer is about 2 KB. */
const MAX_MESSAGE = 16 * 1024
/** Connecting takes about ten. With so few, nobody can send anything else through here. */
const MAX_FROM_GUEST = 40
const FROM_HOST = { atOnce: 400, perSecond: 10 }
/** By then a guest is connected or never will be (ms). */
const PATIENCE = 60_000

type Socket = { kind: 'host'; key: string } | { kind: 'guest'; number: number; sent: number; since: number } | { kind: 'refused' }

const read = (socket: WebSocket) => socket.deserializeAttachment() as Socket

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

function closeGuest(socket: WebSocket, code: number, reason: string) {
  const message = new Uint8Array(2)
  new DataView(message.buffer).setUint16(0, code, true)
  send(socket, message)
  close(socket, code, reason)
}

function frame(type: number, number: number, body: Uint8Array = new Uint8Array()) {
  const data = new Uint8Array(HEADER + body.length)
  data[0] = type
  new DataView(data.buffer).setUint32(1, number, true)
  data.set(body, HEADER)
  return data
}

export class Meeting extends DurableObject<Env> {
  /** How many messages a host may still send. Forgotten while asleep, which takes 10 quiet seconds. */
  private readonly allowances = new Map<string, { left: number; at: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Answered without waking up. The host uses it to notice a dead connection.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private open(tag: string) {
    return this.ctx.getWebSockets(tag).filter((x) => x.readyState === WebSocket.OPEN)
  }

  override async fetch(request: Request): Promise<Response> {
    const isHost = new URL(request.url).pathname.startsWith('/host/')
    const { 0: theirs, 1: ours } = new WebSocketPair()
    if (isHost) this.addHost(ours)
    else this.addGuest(ours)
    return new Response(null, { status: 101, webSocket: theirs })
  }

  /**
   * Whoever knows the room was given the link. The newest host wins: the old connection is often dead without
   * anyone having noticed.
   */
  private addHost(socket: WebSocket) {
    for (const old of this.open('host')) close(old, REPLACED, 'Connected again from somewhere else')
    for (const guest of this.open('guest')) closeGuest(guest, NO_HOST, 'The host reconnected')
    this.ctx.acceptWebSocket(socket, ['host'])
    socket.serializeAttachment({ kind: 'host', key: crypto.randomUUID() } satisfies Socket)
  }

  private addGuest(socket: WebSocket) {
    const now = Date.now()
    const guests = this.open('guest').filter((x) => {
      const from = read(x)
      if (from.kind !== 'guest' || now - from.since < PATIENCE) return true
      closeGuest(x, TOO_MUCH, 'Took too long')
      return false
    })
    const host = this.open('host')[0]
    // A browser only gets to see why once the connection was open.
    if (!host || guests.length >= MAX_GUESTS) {
      this.ctx.acceptWebSocket(socket, ['refused'])
      socket.serializeAttachment({ kind: 'refused' } satisfies Socket)
      if (host) closeGuest(socket, FULL, 'Too many guests at once')
      else closeGuest(socket, NO_HOST, 'Nobody shares this map')
      return
    }
    let number: number
    do number = crypto.getRandomValues(new Uint32Array(1))[0]!
    while (this.ctx.getWebSockets(String(number)).length)
    this.ctx.acceptWebSocket(socket, ['guest', String(number)])
    socket.serializeAttachment({ kind: 'guest', number, sent: 0, since: now } satisfies Socket)
    send(host, frame(OPEN, number))
  }

  override async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
    // One that ignores that it was closed can still send.
    if (socket.readyState !== WebSocket.OPEN) return
    const from = read(socket)
    if (from.kind === 'refused') return
    if (typeof message === 'string' || message.byteLength > MAX_MESSAGE) return close(socket, TOO_MUCH, 'Not a message this takes')
    const data = new Uint8Array(message)
    if (from.kind === 'guest') {
      if (from.sent >= MAX_FROM_GUEST) return closeGuest(socket, TOO_MUCH, 'Too many messages')
      socket.serializeAttachment({ ...from, sent: from.sent + 1 } satisfies Socket)
      const host = this.open('host')[0]
      if (host) send(host, frame(DATA, from.number, data))
      else closeGuest(socket, NO_HOST, 'Nobody shares this map')
      return
    }
    if (data.length < HEADER || !this.isAllowed(from.key)) return close(socket, TOO_MUCH, 'Too many messages')
    const guest = this.ctx.getWebSockets(String(new DataView(message).getUint32(1, true)))[0]
    if (!guest) return
    if (data[0] === DATA) send(guest, data.subarray(HEADER))
    else if (data[0] === CLOSE) closeGuest(guest, FULL, 'Too many guests')
  }

  private isAllowed(key: string) {
    const now = Date.now()
    const known = this.allowances.get(key) ?? { left: FROM_HOST.atOnce, at: now }
    const left = Math.min(FROM_HOST.atOnce, known.left + ((now - known.at) / 1000) * FROM_HOST.perSecond) - 1
    this.allowances.set(key, { left, at: now })
    return left >= 0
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
    if (from.kind === 'host') {
      this.allowances.delete(from.key)
      if (!this.open('host').length) for (const guest of this.open('guest')) closeGuest(guest, NO_HOST, 'The host left')
    } else if (from.kind === 'guest') {
      const host = this.open('host')[0]
      if (host) send(host, frame(CLOSE, from.number))
    }
  }
}
