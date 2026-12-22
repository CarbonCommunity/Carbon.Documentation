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

/**
 * Matches answers to calls. Answers only carry the name of the call, so there is one call
 * per name on its way at a time and the others wait for it.
 */
export abstract class Link implements ServerLink {
  abstract readonly kind: ConnectionKind
  readonly state = shallowRef<ConnectionState>({ status: 'idle' })
  readonly traffic: Traffic = reactive({ sent: 0, received: 0, messagesSent: 0, messagesReceived: 0 })

  private readonly listeners = new Map<number, Set<(reader: Reader, isNews: boolean) => void>>()
  private readonly running = new Map<number, { call: Pending; isSent: boolean; timer?: ReturnType<typeof setTimeout> }>()
  private readonly waiting = new Map<number, Pending[]>()
  /** Calls that ran out of time. Their answer can still come, and must not go to the next call with that name. */
  private readonly overdue = new Set<number>()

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
    const timer = setTimeout(() => {
      if (call.name !== FENCE) this.overdue.add(id)
      this.finish(id)
      call.reject(new CallError('timeout', 'The server didn’t answer. Your account may not be allowed to do this, or this server doesn’t have it.'))
    }, call.timeout)
    this.running.set(id, { call, isSent: true, timer })
    try {
      this.transmit(call.name, call.write)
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
  }

  protected rejectAll() {
    const calls = [...this.running.values()].map((x) => x.call).concat([...this.waiting.values()].flat())
    for (const { timer } of this.running.values()) clearTimeout(timer)
    this.running.clear()
    this.waiting.clear()
    this.overdue.clear()
    for (const call of calls) call.reject(new CallError('closed', 'The connection closed before the server answered'))
  }
}

export interface Target {
  address: string
  password: string
  secure: boolean
}

export const NO_ANSWER = 'The server didn’t answer, or it refused the password.'
const OPEN_TIMEOUT = 10_000
const GREETING_TIMEOUT = 20_000
/** Longer than the server's limit of five attempts in five seconds. */
const RETRY_DELAYS = [2, 5, 10, 20, 30]

/** A connection over a WebSocket that comes back by itself after it was up once. */
export abstract class SocketLink extends Link {
  private socket: WebSocket | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private attempt = 0
  private wasOnline = false

  constructor(private readonly target: Target) {
    super()
  }

  /** What the server has to answer before the connection counts as online. */
  protected abstract greet(): void
  protected abstract handle(data: ArrayBuffer | string): boolean
  protected abstract readonly noGreeting: string

  open() {
    this.state.value = { status: 'connecting' }
    this.wasOnline = false
    this.attempt = 0
    this.connect()
  }

  retry() {
    if (this.state.value.status === 'reconnecting') this.connect()
    else if (this.state.value.status === 'failed') this.open()
  }

  close() {
    this.drop()
    this.rejectAll()
    this.state.value = { status: 'idle' }
  }

  protected write(data: Uint8Array | string) {
    if (this.socket?.readyState !== WebSocket.OPEN) throw new CallError('closed', 'The server isn’t connected')
    this.socket.send(data as Uint8Array<ArrayBuffer> | string)
    this.traffic.sent += data.length
    this.traffic.messagesSent++
  }

  /** Lets go of the socket first, so its late events can't touch the next one. */
  private drop() {
    clearTimeout(this.timer)
    const socket = this.socket
    this.socket = null
    socket?.close()
  }

  private connect() {
    this.drop()
    let socket: WebSocket
    try {
      socket = new WebSocket(`${this.target.secure ? 'wss' : 'ws'}://${this.target.address}/${this.target.password}`)
    } catch (error) {
      const isBlocked = error instanceof DOMException && error.name === 'SecurityError'
      this.state.value = { status: 'failed', reason: isBlocked ? 'The browser blocked it: a page on https can’t open an unencrypted connection.' : 'That address isn’t valid.' }
      return
    }
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    this.timer = setTimeout(() => this.lost(socket, 'Nothing answered within 10 seconds.'), OPEN_TIMEOUT)

    socket.onopen = () => {
      if (socket !== this.socket) return
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.lost(socket, this.noGreeting), GREETING_TIMEOUT)
      this.greet()
    }
    socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      if (socket !== this.socket) return
      this.traffic.received += typeof event.data === 'string' ? event.data.length : event.data.byteLength
      this.traffic.messagesReceived++
      if (!this.handle(event.data) || this.state.value.status === 'online') return
      clearTimeout(this.timer)
      this.attempt = 0
      this.wasOnline = true
      this.state.value = { status: 'online' }
    }
    socket.onclose = () => this.lost(socket, NO_ANSWER)
  }

  private lost(socket: WebSocket, reason: string) {
    if (socket !== this.socket) return
    this.drop()
    this.rejectAll()
    if (!this.wasOnline) {
      this.state.value = { status: 'failed', reason }
      return
    }
    const delay = RETRY_DELAYS[Math.min(this.attempt, RETRY_DELAYS.length - 1)] * 1000
    this.attempt++
    this.state.value = { status: 'reconnecting', attempt: this.attempt, at: Date.now() + delay }
    this.timer = setTimeout(() => this.connect(), delay)
  }
}
