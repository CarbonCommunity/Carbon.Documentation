import { BridgeConnection, NEEDS_STEAM } from './bridge'
import { idOf } from './keys'
import type { SocketLike, Target } from './link'

/**
 * Reaches a server through the relay (relay/ in this repository) instead of its own address.
 * The other end is Carbon's BridgeRelay.cs. How it starts:
 * 1. This sends the version and a key made for this connection.
 * 2. The server sends its public key, its own key for this connection and a signature over both.
 *    The server's ID is made from its public key, so a relay that pretends to be the server gets caught here.
 * 3. Both make the same two encryption keys, and everything after is AES-GCM with a counter as nonce.
 * 4. From then on it is a normal Bridge connection. Version 1 is for older servers and sends the password first.
 */
const RELAY: string = import.meta.env.VITE_RELAY || 'wss://panel.carbon-relay.workers.dev'

const PASSWORD_VERSION = 1
const VERSION = 2
const KEY = 65
const SIGNATURE = 64
const MAX_PART = 256 * 1024
/** Bigger than anything a server sends. The map picture is the largest. */
const MAX_MESSAGE = 64 * 1024 * 1024

const WRONG_SERVER = 4900
const NO_CRYPTO = 4901
const BROKEN = 4902

const REASONS: Record<number, string> = {
  4000: 'The server ended the connection. Its Carbon may be a different version than this page expects.',
  4003: 'The password is wrong.',
  4004: 'The server isn’t connected to the relay. It may be off, or the relay isn’t turned on there.',
  4008: 'The relay ended the connection because it got too many messages.',
  4029: 'Too many panels are open for this server. Close one first.',
  4030: 'Too many wrong passwords from your address. Wait 10 minutes.',
  [NEEDS_STEAM]: 'This server has no passwords anymore. Sign in with Steam.',
  4011: 'You were signed out.',
  4031: 'The server had more to send than its connection could carry, so it ended this one.',
  [WRONG_SERVER]: 'Something answered that isn’t your server, so nothing was sent to it.',
  [NO_CRYPTO]: 'The relay needs this page to be on https.',
  [BROKEN]: 'A message arrived damaged, so the connection was closed.',
}
/** Trying again won't help until someone changes something. */
const FINAL = new Set([4003, WRONG_SERVER, NO_CRYPTO])

export const isServerId = (text: string) => /^[a-z2-7]{32}$/.test(text)

const encode = (text: string) => new TextEncoder().encode(text)

function join(...parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((sum, x) => sum + x.length, 0))
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}

class Refusal extends Error {
  constructor(readonly code: number) {
    super(REASONS[code])
  }
}

/** One direction. Messages have to go through it in order. */
class Channel {
  private count = 0n

  constructor(private readonly key: CryptoKey) {}

  private algorithm() {
    const iv = new Uint8Array(12)
    new DataView(iv.buffer).setBigUint64(4, this.count++, true)
    return { name: 'AES-GCM', iv }
  }

  encrypt(data: Uint8Array<ArrayBuffer>) {
    return crypto.subtle.encrypt(this.algorithm(), this.key, data)
  }

  async decrypt(data: ArrayBuffer) {
    return new Uint8Array(await crypto.subtle.decrypt(this.algorithm(), this.key, data))
  }
}

/** Looks like the WebSocket of a direct connection, and is open once both sides can encrypt. */
class RelaySocket implements SocketLike {
  onopen: (() => void) | null = null
  onmessage: ((event: { data: ArrayBuffer | string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  readyState: number = WebSocket.CONNECTING

  private readonly socket: WebSocket | null = null
  private readonly mine: Promise<{ pair: CryptoKeyPair; publicKey: Uint8Array<ArrayBuffer> }> | null = null
  private incoming: Channel | null = null
  private outgoing: Channel | null = null
  private parts: Uint8Array[] = []
  private size = 0
  /** Encrypting takes a moment each time, so messages wait for the one before. */
  private receiving: Promise<void> = Promise.resolve()
  private sending: Promise<void> = Promise.resolve()

  constructor(
    private readonly id: string,
    /** Empty for servers without one. */
    private readonly password: string
  ) {
    // Browsers only have it on https and on this computer.
    if (!globalThis.crypto?.subtle) {
      queueMicrotask(() => this.end(NO_CRYPTO))
      return
    }
    const socket = (this.socket = new WebSocket(`${RELAY}/panel/${id}`))
    socket.binaryType = 'arraybuffer'
    this.mine = this.createKey()
    socket.onopen = () => {
      void this.mine!.then(({ publicKey }) => this.pass(join(new Uint8Array([this.password ? PASSWORD_VERSION : VERSION]), publicKey)))
    }
    socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
      this.receiving = this.receiving.then(() => this.receive(event.data)).catch((error: unknown) => this.end(error instanceof Refusal ? error.code : BROKEN))
    }
    // After the messages that came before it.
    socket.onclose = (event) => void this.receiving.then(() => this.end(event.code))
  }

  send(data: Uint8Array<ArrayBuffer> | string) {
    if (typeof data === 'string') throw new TypeError('Bridge only sends binary messages')
    // The caller may use its buffer again.
    this.encrypt(data.slice())
  }

  close() {
    this.readyState = WebSocket.CLOSED
    this.socket?.close()
  }

  private async createKey() {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
    return { pair, publicKey: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)) }
  }

  private pass(data: Uint8Array<ArrayBuffer> | ArrayBuffer) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(data)
  }

  private encrypt(data: Uint8Array) {
    this.sending = this.sending
      .then(async () => {
        for (let at = 0; at === 0 || at < data.length; at += MAX_PART) {
          const isLast = at + MAX_PART >= data.length
          this.pass(await this.outgoing!.encrypt(join(new Uint8Array([isLast ? 1 : 0]), data.subarray(at, at + MAX_PART))))
        }
      })
      .catch(() => this.end(BROKEN))
  }

  private async receive(data: ArrayBuffer | string) {
    if (this.readyState === WebSocket.CLOSED) return
    if (typeof data === 'string') throw new Refusal(BROKEN)
    // Why it is about to close. Everything encrypted is longer.
    if (data.byteLength === 2) throw new Refusal(new DataView(data).getUint16(0, true))
    if (!this.incoming) {
      await this.meet(new Uint8Array(data))
      return
    }
    const plain = await this.incoming.decrypt(data)
    if (this.readyState !== WebSocket.OPEN) return
    this.parts.push(plain.subarray(1))
    this.size += plain.length
    if (this.size > MAX_MESSAGE) throw new Refusal(BROKEN)
    if (plain[0] !== 1) return
    const whole = join(...this.parts)
    this.parts = []
    this.size = 0
    this.onmessage?.({ data: whole.buffer })
  }

  private async meet(answer: Uint8Array<ArrayBuffer>) {
    if (answer.length !== KEY * 2 + SIGNATURE) throw new Refusal(WRONG_SERVER)
    const identity = answer.slice(0, KEY)
    const theirs = answer.slice(KEY, KEY * 2)
    const { pair, publicKey } = await this.mine!
    const transcript = join(encode('carbon-relay-1 session '), publicKey, theirs, identity)

    const signer = await crypto.subtle.importKey('raw', identity, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const isSigned = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, signer, answer.slice(KEY * 2), transcript)
    if (!isSigned || (await idOf(identity)) !== this.id) throw new Refusal(WRONG_SERVER)

    const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256)
    const secret = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
    const salt = await crypto.subtle.digest('SHA-256', transcript)
    const keys = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encode('carbon-relay-1 keys') }, secret, 512)
    this.outgoing = new Channel(await crypto.subtle.importKey('raw', keys.slice(0, 32), 'AES-GCM', false, ['encrypt']))
    this.incoming = new Channel(await crypto.subtle.importKey('raw', keys.slice(32), 'AES-GCM', false, ['decrypt']))
    if (this.readyState !== WebSocket.CONNECTING) return

    if (this.password) this.encrypt(encode(this.password))
    this.readyState = WebSocket.OPEN
    this.onopen?.()
  }

  private end(code: number) {
    if (this.readyState === WebSocket.CLOSED) return
    this.close()
    this.onclose?.({ code })
  }
}

/** Bridge through the relay: the same messages, without an open port on the server. */
export class RelayConnection extends BridgeConnection {
  constructor(private readonly server: Omit<Target, 'secure'>) {
    // The ID is the address, so it's known before anything connects.
    super({ ...server, secure: true, serverId: server.address })
  }

  protected override createSocket(): SocketLike {
    return new RelaySocket(this.server.address, this.path)
  }

  protected override explain(code: number) {
    if (code === 4000 && !this.usesPassword) return { reason: 'The server ended the connection. If its Carbon is older, it still needs a password.', isFinal: false }
    return { reason: REASONS[code] ?? 'The relay didn’t answer.', isFinal: FINAL.has(code) }
  }
}
