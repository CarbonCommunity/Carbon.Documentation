import { reactive, shallowRef } from 'vue'
import { BinaryReader, rpcId } from './protocol'
import type { ConnectionKind, ConnectionState, Reader, ServerLink, Traffic, Writer } from './types'

export class CallError extends Error {
  constructor(
    readonly kind: 'timeout' | 'closed' | 'unsupported',
    message: string
  ) {
    super(message)
  }
}

interface Pending {
  name: string
  read: (reader: Reader) => unknown
  write?: (writer: Writer) => void
  timeout: number
  resolve: (value: never) => void
  reject: (reason: unknown) => void
}

const CALL_TIMEOUT = 10_000
/** Any account may ask this and the server answers in order, so its answer means nothing older is still on its way. */
const FENCE = 'AccountPermissions'
/** Every server answers this to anyone, also while it starts, so silence after it means that the server hangs. */
const PROBE = 'ServerInfo'

/**
 * Matches answers to calls. Answers only carry the name of the call, so there is one call
 * per name on its way at a time and the others wait for it.
 */
export abstract class Link implements ServerLink {
  abstract readonly kind: ConnectionKind
  readonly state = shallowRef<ConnectionState>({ status: 'idle' })
  readonly traffic: Traffic = reactive({ sent: 0, received: 0, messagesSent: 0, messagesReceived: 0 })
  readonly isSlow = shallowRef(false)

  private readonly listeners = new Map<number, Set<(reader: Reader, isNews: boolean) => void>>()
  private readonly running = new Map<number, { call: Pending; isSent: boolean; timer?: ReturnType<typeof setTimeout> }>()
  private readonly waiting = new Map<number, Pending[]>()
  /** Calls that ran out of time. Their answer can still come, and must not go to the next call with that name. */
  private readonly overdue = new Set<number>()
  private probesSent = 0
  private probesAnswered = 0
  /** Calls that ran out of time, and the probe whose answer shows that theirs isn't coming. */
  private readonly doubtful: { probe: number; giveUp: () => void }[] = []

  protected abstract transmit(name: string, write?: (writer: Writer) => void): void
  abstract retry(): void
  abstract close(): void

  call<T>(name: string, read: (reader: Reader) => T, write?: (writer: Writer) => void, timeout = CALL_TIMEOUT): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.state.value.status !== 'online') {
        reject(new CallError('closed', 'The server isn’t connected'))
        return
      }
      const call: Pending = { name, read, write, timeout, resolve: resolve as (value: never) => void, reject }
      const id = rpcId(name)
      if (!this.running.has(id)) this.start(id, call)
      else this.waiting.set(id, [...(this.waiting.get(id) ?? []), call])
    })
  }

  send(name: string, write?: (writer: Writer) => void) {
    if (this.state.value.status !== 'online') throw new CallError('closed', 'The server isn’t connected')
    this.transmit(name, write)
  }

  on(name: string, handler: (reader: Reader, isNews: boolean) => void) {
    const id = rpcId(name)
    let handlers = this.listeners.get(id)
    if (!handlers) this.listeners.set(id, (handlers = new Set()))
    handlers.add(handler)
    return () => void handlers.delete(handler)
  }

  protected probe() {
    this.probesSent++
    this.transmit(PROBE)
  }

  private start(id: number, call: Pending) {
    if (!this.overdue.has(id)) {
      this.ask(id, call)
      return
    }
    this.running.set(id, { call, isSent: false })
    this.call(FENCE, () => {}).then(
      () => {
        this.overdue.delete(id)
        if (this.running.get(id)?.call === call) this.ask(id, call)
      },
      (error: unknown) => {
        if (this.running.get(id)?.call !== call) return
        this.finish(id)
        call.reject(error)
      }
    )
  }

  private ask(id: number, call: Pending) {
    const giveUp = () => {
      if (this.running.get(id)?.call !== call) return
      if (call.name !== FENCE) this.overdue.add(id)
      this.finish(id)
      call.reject(new CallError('timeout', 'The server didn’t answer. Your account may not be allowed to do this, or this server doesn’t have it.'))
    }
    // A server that hangs, like while it starts, answers everything later. Only one that answers what came after this has skipped it.
    const timer = setTimeout(() => {
      try {
        this.probe()
        this.doubtful.push({ probe: this.probesSent, giveUp })
      } catch {
        giveUp()
      }
    }, call.timeout)
    this.running.set(id, { call, isSent: true, timer })
    try {
      if (call.name === PROBE) this.probe()
      else this.transmit(call.name, call.write)
    } catch (error) {
      this.finish(id)
      call.reject(error)
    }
  }

  private finish(id: number) {
    const running = this.running.get(id)
    if (!running) return
    clearTimeout(running.timer)
    this.running.delete(id)
    const next = this.waiting.get(id)?.shift()
    if (next) this.start(id, next)
  }

  protected receive(id: number, body: Uint8Array) {
    const running = this.running.get(id)
    const isNews = !running?.isSent
    if (running?.isSent) {
      try {
        running.call.resolve(running.call.read(new BinaryReader(body)) as never)
      } catch (error) {
        running.call.reject(error)
      }
      this.finish(id)
    }
    for (const handler of this.listeners.get(id) ?? []) {
      try {
        handler(new BinaryReader(body), isNews)
      } catch (error) {
        console.error(`Couldn’t read a message from the server (${id})`, error)
      }
    }
    if (id !== rpcId(PROBE)) return
    this.probesAnswered++
    while (this.doubtful[0] && this.doubtful[0].probe <= this.probesAnswered) this.doubtful.shift()!.giveUp()
  }

  protected rejectAll() {
    const calls = [...this.running.values()].map((x) => x.call).concat([...this.waiting.values()].flat())
    for (const { timer } of this.running.values()) clearTimeout(timer)
    this.running.clear()
    this.waiting.clear()
    this.overdue.clear()
    this.doubtful.length = 0
    this.probesSent = this.probesAnswered = 0
    for (const call of calls) call.reject(new CallError('closed', 'The connection closed before the server answered'))
  }
}

export interface Target {
  address: string
  password: string
  secure: boolean
  /** The ID it had before. Another one is another server. */
  serverId?: string
}

/** The part of a WebSocket a connection uses, so something else can take its place. */
export interface SocketLike {
  onopen: (() => void) | null
  onmessage: ((event: { data: ArrayBuffer | string }) => void) | null
  onclose: ((event: { code: number }) => void) | null
  readonly readyState: number
  /** Something at the address took the connection, even if it said nothing useful yet. Without it, that is when it's open. */
  readonly isReached?: boolean
  send(data: Uint8Array<ArrayBuffer> | string): void
  close(): void
}

export const isLocal = (address: string) => /^(localhost|127(\.\d+){3}|\[::1\])(:|$)/i.test(address)

/** The page is encrypted and the connection wouldn't be, which browsers refuse unless the server is this computer. */
export const isInsecure = ({ address, secure }: Pick<Target, 'address' | 'secure'>) => location.protocol === 'https:' && !secure && !isLocal(address)

const BLOCKED = 'The browser blocked it: a page on https can’t open an unencrypted connection. Use the relay instead.'
export const NO_ANSWER = 'The server didn’t answer, or it refused the password.'
/** This long without an answer it asks for one, and after the same time again the connection counts as slow. */
const QUIET = 3_000
/** How long something at the address may take to accept the connection (ms). Servers do that even while they start. */
const REACH = 15_000
/** The same when the browser most likely blocks it. Safari does without saying so. Others say so, or were told to allow it. */
const REACH_BLOCKED = 5_000
/** What browsers close a socket with that had no proper end, like one they didn't let through. */
const NEVER_OPENED = 1006
/** Longer than the server's limit of five attempts in five seconds. */
const RETRY_DELAYS = [2, 5, 10, 20, 30]

/**
 * A connection over a WebSocket that comes back by itself after it was up once.
 * It never ends one because the server is quiet: a server that starts can hang for minutes. Only a socket that closed, or never reached
 * anything, is lost.
 */
export abstract class SocketLink extends Link {
  private socket: SocketLike | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  /** Set from the first message the server hasn't reacted to until it says anything. */
  private quietTimer: ReturnType<typeof setTimeout> | undefined
  private attempt = 0
  private wasOnline = false

  constructor(protected readonly target: Target) {
    super()
  }

  /** What the server has to answer before the connection counts as online. */
  protected abstract greet(): void
  protected abstract handle(data: ArrayBuffer | string): boolean

  /** What comes after the address. RCON and older Bridge servers want the password there. */
  protected get path() {
    return this.target.password
  }

  /** True when it should connect again right away, in another way than before. */
  protected startsOver(_code: number) {
    return false
  }

  protected createSocket(): SocketLike {
    const socket = new WebSocket(`${this.target.secure ? 'wss' : 'ws'}://${this.target.address}/${this.path}`)
    socket.binaryType = 'arraybuffer'
    return socket as SocketLike
  }

  /** What a closed connection means. After a final one it doesn't try again by itself. */
  protected explain(_code: number): { reason: string; isFinal: boolean } {
    return { reason: NO_ANSWER, isFinal: false }
  }

  open() {
    this.state.value = { status: 'connecting' }
    this.wasOnline = false
    this.attempt = 0
    this.connect()
  }

  retry() {
    if (this.state.value.status === 'reconnecting') this.connect()
    else if (this.state.value.status === 'failed' || this.state.value.status === 'signin') this.open()
  }

  close() {
    this.drop()
    this.rejectAll()
    this.state.value = { status: 'idle' }
  }

  /** Gives up until someone does something. */
  protected stop(state: ConnectionState) {
    this.drop()
    this.rejectAll()
    this.state.value = state
  }

  protected write(data: Uint8Array | string) {
    if (this.socket?.readyState !== WebSocket.OPEN) throw new CallError('closed', 'The server isn’t connected')
    this.socket.send(data as Uint8Array<ArrayBuffer> | string)
    this.traffic.sent += data.length
    this.traffic.messagesSent++
    this.expect()
  }

  private get isReached() {
    return this.socket?.isReached ?? this.socket?.readyState === WebSocket.OPEN
  }

  private expect() {
    this.quietTimer ??= setTimeout(() => {
      this.quietTimer = setTimeout(() => {
        // Until something is there, it's connecting and not slow.
        if (this.isReached) return void (this.isSlow.value = true)
        this.quietTimer = undefined
        this.expect()
      }, QUIET)
      // What was sent may be something it never answers.
      if (this.state.value.status !== 'online') return
      try {
        this.probe()
      } catch {
        // The socket is closing, and says so itself.
      }
    }, QUIET)
  }

  private hear() {
    clearTimeout(this.quietTimer)
    this.quietTimer = undefined
    this.isSlow.value = false
  }

  /** Lets go of the socket first, so its late events can't touch the next one. */
  private drop() {
    clearTimeout(this.timer)
    this.hear()
    const socket = this.socket
    this.socket = null
    socket?.close()
  }

  protected connect() {
    this.drop()
    this.rejectAll()
    let socket: SocketLike
    try {
      socket = this.createSocket()
    } catch (error) {
      const isBlocked = error instanceof DOMException && error.name === 'SecurityError'
      this.state.value = { status: 'failed', reason: isBlocked ? BLOCKED : 'That address isn’t valid.' }
      return
    }
    this.socket = socket
    this.expect()
    this.timer = setTimeout(() => this.isReached || this.lost(socket, this.unreached), isInsecure(this.target) ? REACH_BLOCKED : REACH)

    socket.onopen = () => {
      if (socket !== this.socket) return
      this.hear()
      this.greet()
    }
    socket.onmessage = (event) => {
      if (socket !== this.socket) return
      this.traffic.received += typeof event.data === 'string' ? event.data.length : event.data.byteLength
      this.traffic.messagesReceived++
      this.hear()
      const isGreeting = this.handle(event.data)
      if (socket !== this.socket || this.state.value.status === 'online') return
      if (!isGreeting) return this.expect()
      this.attempt = 0
      this.wasOnline = true
      this.state.value = { status: 'online' }
    }
    socket.onclose = ({ code }) => {
      if (socket === this.socket && this.startsOver(code)) return this.connect()
      const { reason, isFinal } = this.explain(code)
      this.lost(socket, isInsecure(this.target) && !this.wasOnline && code === NEVER_OPENED ? BLOCKED : reason, isFinal)
    }
  }

  private get unreached() {
    if (isInsecure(this.target)) return BLOCKED
    if (isLocal(this.target.address)) return `Nothing answered. ${this.target.address} is the device you’re on now, so this only works on the computer that runs the server.`
    return 'Nothing answered at that address.'
  }

  private lost(socket: SocketLike, reason: string, isFinal = false) {
    if (socket !== this.socket) return
    this.drop()
    this.rejectAll()
    if (!this.wasOnline || isFinal) {
      this.state.value = { status: 'failed', reason }
      return
    }
    const delay = RETRY_DELAYS[Math.min(this.attempt, RETRY_DELAYS.length - 1)] * 1000
    this.attempt++
    this.state.value = { status: 'reconnecting', attempt: this.attempt, at: Date.now() + delay }
    this.timer = setTimeout(() => this.connect(), delay)
  }
}
