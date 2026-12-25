import type { Ref } from 'vue'
import type { SteamRequest } from './steam'

/** Reads the little-endian values of one message, in the order the server wrote them. */
export interface Reader {
  bool(): boolean
  int32(): number
  uint32(): number
  int64(): bigint
  uint64(): bigint
  float(): number
  string(): string
  vec3(): { x: number; y: number; z: number }
  bytes(length: number): Uint8Array
  readonly remaining: number
}

export interface Writer {
  bool(value: boolean): void
  int32(value: number): void
  uint32(value: number): void
  int64(value: bigint): void
  uint64(value: bigint): void
  float(value: number): void
  string(value: string): void
}

export type ConnectionState =
  | { status: 'idle' }
  | { status: 'connecting' }
  | { status: 'online' }
  | { status: 'reconnecting'; attempt: number; at: number }
  | { status: 'failed'; reason: string }
  /** The server doesn't know this browser yet. The address is Steam's, the reason why it didn't work before, the command one for the server console.
   * newServer is the ID of a server this browser never signed in on, so nothing vouches for it yet. */
  | { status: 'signin'; request: SteamRequest; reason: string; command?: string; newServer?: string }

/** Who is signed in on a server. */
export interface SignedIn {
  steamId: string
  name: string
  isOwner: boolean
}

/**
 * One open server. Names are the ones Carbon uses without "RPC_", like "ServerInfo".
 * The server never answers calls it denies or doesn't know, so `call` rejects after a timeout. While the server answers nothing at all, it waits.
 */
export interface ServerConnection {
  readonly state: Readonly<Ref<ConnectionState>>
  call<T>(name: string, read: (reader: Reader) => T, write?: (writer: Writer) => void, timeout?: number): Promise<T>
  /** For calls that have no answer. */
  send(name: string, write?: (writer: Writer) => void): void
  /** Every message with this name. `isNews` when nobody asked for it. Returns the function that stops listening. */
  on(name: string, handler: (reader: Reader, isNews: boolean) => void): () => void
  close(): void
}

export type ConnectionKind = 'bridge' | 'rcon' | 'demo'

/** Bytes and messages since the page was opened. */
export interface Traffic {
  sent: number
  received: number
  messagesSent: number
  messagesReceived: number
}

/** A connection as the server list hands it out. */
export interface ServerLink extends ServerConnection {
  readonly kind: ConnectionKind
  readonly traffic: Readonly<Traffic>
  /** The server hasn't said anything for a few seconds, though it should have. The connection stays open. */
  readonly isSlow: Readonly<Ref<boolean>>
  /** Skips the wait before the next attempt, or starts over after a failure. */
  retry(): void
  /** Only for connections with accounts. Null until someone is signed in. */
  readonly account?: Readonly<Ref<SignedIn | null>>
  /** Connects again with what Steam gave. */
  signIn?(steamAnswer: string): void
}
