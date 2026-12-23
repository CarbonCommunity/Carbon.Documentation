import { BridgeConnection, NEEDS_STEAM } from './bridge'
import { BROKEN, EncryptedSocket, NO_CRYPTO, NOT_CARBON, WRONG_SERVER } from './encrypted'
import type { Target } from './link'

/**
 * Reaches a server through the relay (relay/ in this repository) instead of its own address.
 * The other end is Carbon's BridgeRelay.cs. The relay only passes on what encrypted.ts makes, and can't read it.
 */
const RELAY: string = import.meta.env.VITE_RELAY || 'wss://panel.carbon-relay.workers.dev'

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
  [NOT_CARBON]: 'Something answered that isn’t your server, so nothing was sent to it.',
  [NO_CRYPTO]: 'The relay needs this page to be on https.',
  [BROKEN]: 'A message arrived damaged, so the connection was closed.',
}
/** Trying again won't help until someone changes something. */
const FINAL = new Set([4003, WRONG_SERVER, NOT_CARBON, NO_CRYPTO])

export const isServerId = (text: string) => /^[a-z2-7]{32}$/.test(text)

/** Bridge through the relay: the same messages, without an open port on the server. */
export class RelayConnection extends BridgeConnection {
  constructor(private readonly server: Omit<Target, 'secure'>) {
    // The ID is the address, so it's known before anything connects.
    super({ ...server, secure: true, serverId: server.address })
  }

  protected override createEncrypted() {
    return new EncryptedSocket(`${RELAY}/panel/${this.server.address}`, this.server.address, this.path)
  }

  protected override explain(code: number) {
    if (code === 4000 && !this.usesPassword) return { reason: 'The server ended the connection. If its Carbon is older, it only takes a password.', isFinal: false }
    return { reason: REASONS[code] ?? 'The relay didn’t answer.', isFinal: FINAL.has(code) }
  }
}
