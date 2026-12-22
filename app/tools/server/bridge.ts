import { shallowRef } from 'vue'
import { createNonce, deviceKey, deviceName, signerOf } from './keys'
import { SocketLink, type Target } from './link'
import { BinaryReader, decodeMessage, encodeCall, rpcId } from './protocol'
import { steamAddress } from './steam'
import type { Reader, SignedIn, Writer } from './types'

const LOGIN_VERSION = 1
/** How the relay says that the server has no passwords anymore. */
export const NEEDS_STEAM = 4010

const NO_CRYPTO = 'Signing in needs this page to be on https, or on this computer.'
const WRONG_SERVER = 'Something answered that isn’t the server you connected to before. If it was set up again or got a new key, remove it from your list and add it again.'
const NOT_CARBON = 'It answered, but not like Carbon’s panel.'

/** In the order of the server's LoginResult. */
const RESULTS = ['ok', 'needsSteam', 'invalid', 'noAccess', 'noOwner', 'steamUnreachable', 'tooManyTries', 'wrongTime'] as const
type Result = (typeof RESULTS)[number]

const readResult = (r: Reader) => ({ result: RESULTS[r.int32()] ?? 'invalid', steamId: r.string(), name: r.string(), isOwner: r.bool() })

/**
 * Carbon's own panel connection: binary messages, every feature. The server's WebControlPanel.Login.cs describes how signing in works.
 * Carbon from before that takes a password in the address, and this still can too.
 */
export class BridgeConnection extends SocketLink {
  readonly kind = 'bridge'
  readonly account = shallowRef<SignedIn | null>(null)
  /** Made from the server's key. Known once it proved that it has the key. */
  serverId = ''
  /** The server turned out not to use its password anymore. */
  isPasswordObsolete = false
  protected readonly noGreeting = 'It connected, but didn’t answer like Bridge. This may be the WebRCON port, or the server is still starting.'

  private password: string
  /** What Steam gave, for the next time it connects. It only works once. */
  private steamAnswer = ''
  /** Goes up with every new socket, so what belongs to an old one stops. */
  private round = 0
  private isLoggingIn = false
  private expected: { id: number; resolve: (reader: Reader) => void } | null = null

  constructor(target: Target) {
    super(target)
    this.password = target.password
  }

  protected get usesPassword() {
    return this.password !== ''
  }

  protected override get path() {
    return this.password
  }

  protected greet() {
    this.round++
    this.expected = null
    this.isLoggingIn = !this.usesPassword
    if (this.isLoggingIn) void this.logIn(this.round)
    else this.askPermissions()
  }

  /** Any account may ask this, so an answer means the panel is there. */
  private askPermissions() {
    this.transmit('AccountPermissions')
  }

  override open() {
    this.round++
    super.open()
  }

  override close() {
    this.round++
    super.close()
  }

  signIn(steamAnswer: string) {
    this.steamAnswer = steamAnswer
    this.open()
  }

  protected transmit(name: string, write?: (writer: Writer) => void) {
    this.write(encodeCall(name, write))
  }

  protected handle(data: ArrayBuffer | string) {
    const message = typeof data === 'string' ? null : decodeMessage(new Uint8Array(data))
    if (!message) return false
    if (this.isLoggingIn) {
      if (this.expected?.id === message.id) this.expected.resolve(new BinaryReader(message.body))
      return false
    }
    if (this.usesPassword && message.id === rpcId('Login')) {
      this.forgetPassword()
      this.connect()
      return false
    }
    this.receive(message.id, message.body)
    return true
  }

  protected override startsOver(code: number) {
    if (code !== NEEDS_STEAM || !this.usesPassword) return false
    this.forgetPassword()
    return true
  }

  private forgetPassword() {
    this.password = ''
    this.isPasswordObsolete = true
  }

  /** Doesn't settle when the connection ends first: that has its own way of showing. */
  private request(name: string, write: (writer: Writer) => void) {
    return new Promise<Reader>((resolve) => {
      this.expected = { id: rpcId(name), resolve }
      this.transmit(name, write)
    })
  }

  private async logIn(round: number) {
    const isOver = () => round !== this.round || this.state.value.status === 'idle'
    try {
      if (!globalThis.crypto?.subtle) return this.stop({ status: 'failed', reason: NO_CRYPTO })

      const mine = createNonce()
      const hello = await this.request('LoginHello', (w) => {
        w.int32(LOGIN_VERSION)
        w.string(mine)
      })
      const [publicKey, theirs, signature] = [hello.string(), hello.string(), hello.string()]
      const serverId = await signerOf(publicKey, `carbon-panel-1 hello ${mine} ${theirs}`, signature)
      if (isOver()) return
      if (!serverId || (this.target.serverId && this.target.serverId !== serverId)) return this.stop({ status: 'failed', reason: WRONG_SERVER })
      this.serverId = serverId

      const device = await deviceKey(serverId)
      // The server's ID is in there, so another server can't pass this on and get in as this browser.
      const proof = await device.sign(`carbon-panel-1 login ${serverId} ${mine} ${theirs} ${device.id}`)
      const address = await steamAddress(serverId, device.id)
      if (isOver()) return
      const steamAnswer = this.steamAnswer
      this.steamAnswer = ''
      const answer = readResult(
        await this.request('Login', (w) => {
          w.string(device.id)
          w.string(proof)
          w.string(steamAnswer)
          w.string(deviceName())
        })
      )
      if (isOver()) return

      if (answer.result === 'ok') {
        this.account.value = { steamId: answer.steamId, name: answer.name, isOwner: answer.isOwner }
        this.isLoggingIn = false
        this.askPermissions()
        return
      }
      this.account.value = null
      this.stop({
        status: 'signin',
        address,
        reason: this.reasonFor(answer.result, answer.steamId),
        command: answer.result === 'noOwner' ? `c.webpanel.setowner ${answer.steamId}` : undefined,
      })
    } catch {
      if (!isOver()) this.stop({ status: 'failed', reason: NOT_CARBON })
    }
  }

  private reasonFor(result: Exclude<Result, 'ok'>, steamId: string) {
    const reasons: Record<typeof result, string> = {
      needsSteam: '',
      invalid: 'The server didn’t accept what Steam sent. Try again. If this page isn’t on carbonmod.gg, its address has to be under Pages in the server’s config.webpanel.json.',
      noAccess: `Steam says you are ${steamId}, and that Steam ID has no account on this server. Ask the owner to add it.`,
      noOwner: `Steam says you are ${steamId}. This server has no owner yet. If it’s yours, run this in its console and sign in again:`,
      steamUnreachable: 'The server couldn’t reach Steam to check who you are. Try again in a moment.',
      tooManyTries: 'Too many tries. Wait 10 minutes.',
      wrongTime: 'The clock of the server is off by more than 10 minutes, so it can’t check what Steam sent. Set it right and try again.',
    }
    return reasons[result]
  }

  protected override explain(_code: number) {
    return {
      reason: this.usesPassword ? 'The server didn’t answer, or it refused the password.' : 'The server didn’t answer. If its Carbon is older, it still needs a password.',
      isFinal: false,
    }
  }
}
