import { SocketLink } from './link'
import { decodeMessage, encodeCall } from './protocol'
import type { Writer } from './types'

/** Carbon's own panel connection: binary messages, every feature. */
export class BridgeConnection extends SocketLink {
  readonly kind = 'bridge'
  protected readonly noGreeting = 'It connected, but didn’t answer like Carbon’s panel. This may be the RCON port, or the server is still starting.'

  /** Any account may ask this, so an answer means the panel is there. */
  protected greet() {
    this.transmit('AccountPermissions')
  }

  protected transmit(name: string, write?: (writer: Writer) => void) {
    this.write(encodeCall(name, write))
  }

  protected handle(data: ArrayBuffer | string) {
    const message = typeof data === 'string' ? null : decodeMessage(new Uint8Array(data))
    if (!message) return false
    this.receive(message.id, message.body)
    return true
  }
}
