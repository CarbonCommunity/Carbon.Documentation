import { decode, encode, lengthOf, type Message } from './messages'

/** Tells browsers what their address looks like from outside. Nothing else goes there. */
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]
/** All browsers take pieces of this size. */
const PIECE = 64 * 1024
const MUCH = 4 * 1024 * 1024

/** What two browsers tell each other through the relay before they can talk directly. */
export type Signal = { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit }

interface Events {
  onSignal(signal: Signal): void
  onOpen(): void
  /** One at a time: the next one waits until this is done. */
  onMessage(message: Message): void | Promise<void>
  /** Once, whether it was ever open or not. */
  onClose(): void
  /** How much of a large message is here. */
  onProgress?(part: number): void
}

/** A direct connection to one other browser. */
export class Peer {
  private readonly connection = new RTCPeerConnection({ iceServers: STUN })
  private channel: RTCDataChannel | null = null
  private sending: Promise<void> = Promise.resolve()
  private receiving: Promise<void> = Promise.resolve()
  private signals: Promise<void> = Promise.resolve()
  private whole: Uint8Array<ArrayBuffer> | null = null
  private filled = 0
  private isClosed = false

  /** `limit` is the largest message it takes. */
  constructor(private readonly events: Events, isCaller: boolean, private readonly limit: number) {
    const { connection } = this
    connection.onicecandidate = ({ candidate }) => candidate && events.onSignal({ candidate: candidate.toJSON() })
    // Short gaps pass by themselves: that is only "disconnected".
    connection.onconnectionstatechange = () => /^(failed|closed)$/.test(connection.connectionState) && this.close()
    if (!isCaller) connection.ondatachannel = ({ channel }) => this.use(channel)
    else {
      this.use(connection.createDataChannel('map'))
      this.signals = connection.setLocalDescription().then(() => events.onSignal({ description: connection.localDescription!.toJSON() })).catch(() => this.close())
    }
  }

  get isOpen() {
    return this.channel?.readyState === 'open'
  }

  signal(signal: Signal) {
    const { connection } = this
    this.signals = this.signals
      .then(async () => {
        if (this.isClosed) return
        // One that makes no sense here is no reason to stop: there are others.
        if ('candidate' in signal) return void (await connection.addIceCandidate(signal.candidate).catch(() => {}))
        await connection.setRemoteDescription(signal.description)
        if (signal.description.type !== 'offer') return
        await connection.setLocalDescription()
        this.events.onSignal({ description: connection.localDescription!.toJSON() })
      })
      .catch(() => this.close())
  }

  /** Whether something is still on its way out. */
  get isBusy() {
    return this.queued > 0
  }

  private queued = 0

  /** In the order of the calls, even when a message takes a while to make. */
  send(message: Message | Promise<Message>) {
    this.pass(Promise.resolve(message).then(encode))
  }

  /** The same for one that is already made, to send it to several. */
  pass(made: Promise<Uint8Array<ArrayBuffer>>) {
    // It may fail while the ones before are still on their way.
    made.catch(() => {})
    this.queued++
    this.sending = this.sending
      .then(async () => {
        const data = await made
        for (let at = 0; at < data.length; at += PIECE) {
          await this.drain()
          if (!this.isOpen) return
          this.channel!.send(data.subarray(at, at + PIECE))
        }
      })
      .catch(() => this.close())
      .finally(() => this.queued--)
  }

  private drain() {
    const { channel } = this
    if (!channel || channel.bufferedAmount < MUCH) return
    return new Promise<void>((resolve) => {
      const done = () => {
        channel.removeEventListener('bufferedamountlow', done)
        channel.removeEventListener('close', done)
        resolve()
      }
      channel.addEventListener('bufferedamountlow', done)
      channel.addEventListener('close', done)
    })
  }

  private use(channel: RTCDataChannel) {
    this.channel = channel
    channel.binaryType = 'arraybuffer'
    channel.bufferedAmountLowThreshold = MUCH / 4
    channel.onopen = () => this.events.onOpen()
    channel.onclose = () => this.close()
    channel.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
      if (this.isClosed) return
      if (typeof data === 'string') return this.close()
      this.take(new Uint8Array(data))
    }
  }

  /** Messages never share a piece. */
  private take(piece: Uint8Array<ArrayBuffer>) {
    if (!this.whole) {
      const length = piece.length < 5 ? Infinity : lengthOf(piece)
      if (length > this.limit) return this.close()
      this.whole = new Uint8Array(length)
      this.filled = 0
    }
    const { whole } = this
    if (this.filled + piece.length > whole.length) return this.close()
    whole.set(piece, this.filled)
    this.filled += piece.length
    if (whole.length > PIECE * 8) this.events.onProgress?.(this.filled / whole.length)
    if (this.filled < whole.length) return
    this.whole = null
    this.receiving = this.receiving.then(async () => {
      if (!this.isClosed) await this.events.onMessage(await decode(whole))
    }).catch(() => this.close())
  }

  /** Closes once everything sent so far is on its way. */
  finish() {
    void this.sending.then(() => setTimeout(() => this.close(), 1000))
  }

  close() {
    if (this.isClosed) return
    this.isClosed = true
    this.channel?.close()
    this.connection.close()
    this.events.onClose()
  }
}
