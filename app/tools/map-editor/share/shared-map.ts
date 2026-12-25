import { computed, ref, shallowRef, watch } from 'vue'
import { RELAY } from '../../server/relay-address'
import { steamId, steamName } from '../../server/steam'
import { outfit } from '../../control-panel/map3d/outfit'
import type { PlayerPlace } from '../../control-panel/map3d/render/other-players'
import type { MapDocument, Op, SharedLists } from '../model/document'
import type { LogicItem } from '../model/logic'
import { fits } from '../model/tiles'
import { createToken, linkOf, type Lock, lockOf, roomOf } from './invite'
import { type About, encode, type Message, type Person, VERSION } from './messages'
import { Peer, type Signal } from './peer'

/** With more, the host's upload is what everyone waits for. */
const MAX_GUESTS = 8
const LARGEST_MAP = 1024 * 1024 * 1024
const LARGEST_CHANGE = 256 * 1024 * 1024
/** Connecting takes a second or two when it works (ms). */
const PATIENCE = 30_000
const HOST = 0

/** Between the host and the relay, as in relay/src/meeting.ts. */
const OPEN = 1
const DATA = 2
const HEADER = 5

const NAME_KEY = 'map-editor-name'
/** The longest text someone can send at once. */
export const MAX_TEXT = 500
/** Older ones go. */
const MAX_LINES = 200
/** How often the others hear where someone is (ms). */
const EVERY = 100
const REASONS: Record<number, string> = {
  4004: 'Nobody is sharing this map right now. Ask for a new link.',
  4029: 'Too many people are joining at once. Try again in a minute.',
}
const NOT_REACHED = 'No direct connection to the other computer was possible. Some networks don’t allow it: another network or a phone’s hotspot can help.'

interface Guest {
  person: Person
  peer: Peer
  hasAsked: boolean
  /** It has the map, so it gets every change from now on. */
  hasMap: boolean
}

/** Something written in the chat. The name is kept with it, as people leave. */
export interface ChatLine {
  key: number
  from: number
  name: string
  text: string
  time: Date
}

export interface Joined {
  name: string
  file: File
  lists: SharedLists
}

const cleanName = (name: unknown, id: number) => (typeof name === 'string' && name.trim().slice(0, 32)) || (id === HOST ? 'Host' : `Guest ${id}`)

const cleanText = (text: unknown) => (typeof text === 'string' ? text.trim().slice(0, MAX_TEXT) : '')

/** The 17 digits, also out of the address of a profile. */
export const steamIdIn = (text: string) => text.match(/(?<!\d)7656119\d{10}(?!\d)/)?.[0] ?? null

const cleanAbout = (about: Partial<About> | undefined, id: number): Person => ({
  id,
  name: cleanName(about?.name, id),
  steamId: typeof about?.steamId === 'string' ? steamIdIn(about.steamId) ?? undefined : undefined,
  worn: Array.isArray(about?.worn) ? about.worn.filter((x) => typeof x === 'string' && x.length < 64).slice(0, 8) : [],
})

/** What there can only be one of. */
function slotOf(item: LogicItem) {
  if (item.kind === 'rules' || item.kind === 'cargo') return [item.kind]
  if (item.kind === 'options') return [`options ${item.object}`]
  return item.kind === 'wire' ? [`from ${item.from} ${item.output}`, `to ${item.to} ${item.input}`] : []
}

/**
 * Several people editing one map. The browser of whoever shares it is the host: guests are only connected to it, and
 * the order in which changes get there is the one that counts. Everyone sees their own changes at once. A guest keeps
 * them over what comes from the host until the host has confirmed them, so all end up with the same map.
 */
export class SharedMap {
  readonly role = ref<'none' | 'host' | 'guest'>('none')
  /** Whether new guests can get here. */
  readonly isReachable = ref(false)
  readonly isStarting = ref(false)
  readonly people = shallowRef<Person[]>([])
  readonly me = ref(HOST)
  readonly chat = shallowRef<ChatLine[]>([])
  /** How much others wrote since someone last looked at the chat. */
  readonly unread = ref(0)
  private lastLine = 0
  readonly link = ref('')
  /** Why it ended, or didn't start. */
  readonly problem = ref('')
  /** For those whose Steam name isn't known. */
  readonly name = ref(load(NAME_KEY))
  /** Of whoever is signed in on this site. */
  readonly steamId = steamId
  /** Tells where people are, and hears where the others are. */
  whereAmI: (() => PlayerPlace | null) | null = null
  onPlace: ((id: number, place: PlayerPlace) => void) | null = null
  private readonly places = new Map<number, PlayerPlace>()
  private sent = ''
  private pacing: ReturnType<typeof setInterval> | undefined
  readonly hasGuests = computed(() => this.role.value === 'host' && this.people.value.length > 1)

  private document: MapDocument | null = null
  private relay: WebSocket | null = null
  private lock: Lock | null = null
  private timer: ReturnType<typeof setInterval> | undefined
  private readonly guests = new Map<number, Guest>()
  private lastGuest = 0
  /** A guest's connection to the host, and what that hasn't confirmed yet. */
  private host: Peer | null = null
  private pending: Op[] = []
  private stopJoining: ((ex: Error) => void) | null = null
  /** Goes up with every start and end, so what belongs to an earlier one can tell. */
  private round = 0

  /** Until the page goes. */
  readonly stopWatching = watch([this.name, this.steamId, steamName, () => outfit.worn], () => {
    keep(NAME_KEY, this.name.value)
    if (this.role.value === 'host') this.tellPeople()
    else if (this.role.value === 'guest') this.host?.send({ type: 'about', about: this.about })
  })

  private get about(): About {
    return { name: steamName.value || this.name.value, steamId: this.steamId.value || undefined, worn: [...outfit.worn] }
  }

  // ---------- Where everyone is ----------

  private startPacing() {
    clearInterval(this.pacing)
    this.sent = ''
    this.pacing = setInterval(() => {
      const place = this.whereAmI?.()
      if (!place) return
      const now = JSON.stringify(place, (_, x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x))
      if (now === this.sent) return
      // While a map or a large change goes out, only the newest place matters.
      if (this.host?.isBusy) return
      this.sent = now
      const known: PlayerPlace = JSON.parse(now)
      if (this.role.value === 'host') this.tellPlace(HOST, known)
      else this.host?.send({ type: 'place', id: this.me.value, place: known })
    }, EVERY)
  }

  private tellPlace(id: number, place: PlayerPlace, from?: Guest) {
    this.places.set(id, place)
    const others = [...this.guests.values()].filter((x) => x.hasMap && x !== from)
    if (!others.length) return
    const made = encode({ type: 'place', id, place })
    for (const { peer } of others) if (!peer.isBusy) peer.pass(made)
  }

  // ---------- Chat ----------

  say(written: string) {
    const text = cleanText(written)
    if (!text || this.role.value === 'none') return
    const id = this.me.value
    this.addLine(id, text)
    if (this.role.value === 'host') this.tellText(id, text)
    else this.host?.send({ type: 'chat', id, text })
  }

  private tellText(id: number, text: string, from?: Guest) {
    const others = [...this.guests.values()].filter((x) => x.hasMap && x !== from)
    if (!others.length) return
    const made = encode({ type: 'chat', id, text })
    for (const { peer } of others) peer.pass(made)
  }

  private addLine(from: number, text: string) {
    const name = this.people.value.find((x) => x.id === from)?.name ?? cleanName(undefined, from)
    this.chat.value = [...this.chat.value, { key: ++this.lastLine, from, name, text, time: new Date() }].slice(-MAX_LINES)
    if (from !== this.me.value) this.unread.value++
  }

  // ---------- Hosting ----------

  async start(document: MapDocument) {
    this.leave()
    this.problem.value = ''
    const round = this.round
    this.isStarting.value = true
    try {
      checkBrowser()
      const token = createToken()
      const [room, lock] = await Promise.all([roomOf(token), lockOf(token)])
      if (round !== this.round) return
      this.lock = lock
      this.document = document
      await this.meet(room, round)
      if (round !== this.round) return
      this.role.value = 'host'
      this.me.value = HOST
      this.link.value = linkOf(token)
      document.onOp = (op) => {
        this.spread(op)
        this.tidy(op)
      }
      this.tellPeople()
      this.startPacing()
    } catch (ex) {
      if (round !== this.round) return
      this.leave()
      this.problem.value = (ex as Error).message
    } finally {
      this.isStarting.value = false
    }
  }

  /** Waits at the relay for guests, and comes back when the connection drops. Those who are here don't need it. */
  private meet(room: string, round: number, wait = 2000): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = (this.relay = new WebSocket(`${RELAY}/host/${room}`))
      socket.binaryType = 'arraybuffer'
      let isAnswered = true
      let isLost = false
      const lose = (code = 0) => {
        if (isLost) return
        isLost = true
        clearInterval(this.timer)
        socket.close()
        reject(new Error('The relay that connects people didn’t answer. Check your internet connection.'))
        if (round !== this.round || this.role.value !== 'host') return
        this.isReachable.value = false
        // Someone else with the link hosts there now.
        if (code === 4009) return
        setTimeout(() => round === this.round && void this.meet(room, round, Math.min(wait * 2, 60_000)).catch(() => {}), wait)
      }
      socket.onopen = () => {
        if (round !== this.round) return socket.close()
        this.isReachable.value = true
        wait = 2000
        this.timer = setInterval(() => {
          if (!isAnswered) return lose()
          isAnswered = false
          socket.send('ping')
        }, 30_000)
        resolve()
      }
      socket.onclose = ({ code }) => lose(code)
      let opening: Promise<void> = Promise.resolve()
      socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
        isAnswered = true
        if (typeof data === 'string' || data.byteLength < HEADER || round !== this.round) return
        const number = new DataView(data).getUint32(1, true)
        const type = new Uint8Array(data)[0]
        if (type === OPEN) this.welcome(number, socket)
        else if (type === DATA) {
          const body = new Uint8Array(data.slice(HEADER))
          // Not from someone with the link if it can't be opened.
          opening = opening.then(async () => this.guests.get(number)?.peer.signal((await this.lock!.open(body)) as Signal)).catch(() => {})
        }
      }
    })
  }

  private welcome(number: number, socket: WebSocket) {
    const person: Person = cleanAbout(undefined, ++this.lastGuest)
    let sealing: Promise<void> = Promise.resolve()
    const lock = this.lock!
    const peer = new Peer(
      {
        onSignal: (signal) => {
          sealing = sealing.then(async () => {
            const body = await lock.close(signal)
            const data = new Uint8Array(HEADER + body.length)
            data[0] = DATA
            new DataView(data.buffer).setUint32(1, number, true)
            data.set(body, HEADER)
            if (socket.readyState === WebSocket.OPEN) socket.send(data)
          })
        },
        onOpen: () => clearTimeout(patience),
        onMessage: (message) => this.fromGuest(guest, message),
        onClose: () => {
          clearTimeout(patience)
          if (this.guests.get(number) !== guest) return
          this.guests.delete(number)
          this.places.delete(guest.person.id)
          if (guest.hasMap) this.tellPeople()
        },
      },
      true,
      LARGEST_CHANGE
    )
    const patience = setTimeout(() => peer.close(), PATIENCE)
    const guest: Guest = { person, peer, hasAsked: false, hasMap: false }
    this.guests.set(number, guest)
  }

  private fromGuest(guest: Guest, message: Message) {
    const document = this.document
    if (!document) return
    if (message.type === 'hello') {
      const isFull = [...this.guests.values()].filter((x) => x.hasAsked).length >= MAX_GUESTS
      if (guest.hasAsked) return
      if (message.version !== VERSION || isFull) {
        guest.peer.send({ type: 'refused', reason: isFull ? 'full' : 'version' })
        return guest.peer.finish()
      }
      guest.person = cleanAbout(message.about, guest.person.id)
      guest.hasAsked = true
      const file = document.beside!.keeper.snapshot(document, () => {
        if (this.document !== document) return
        // What changes from here on goes out after it.
        const lists = document.sharedLists()
        const { value: name } = document.name
        guest.peer.send(file.then(async (x) => ({ type: 'map', name, you: guest.person.id, lists, file: new Uint8Array(await x.arrayBuffer()) })))
        guest.hasMap = true
        this.tellPeople()
        for (const [id, place] of this.places) guest.peer.send({ type: 'place', id, place })
      })
      file.catch(() => guest.peer.close())
    } else if (message.type === 'about') {
      guest.person = cleanAbout(message.about, guest.person.id)
      if (guest.hasMap) this.tellPeople()
    } else if (message.type === 'place' && guest.hasMap) {
      this.tellPlace(guest.person.id, message.place, guest)
      this.onPlace?.(guest.person.id, message.place)
    } else if (message.type === 'chat' && guest.hasMap) {
      const text = cleanText(message.text)
      if (!text) return
      this.addLine(guest.person.id, text)
      this.tellText(guest.person.id, text, guest)
    } else if (message.type === 'op' && guest.hasMap) {
      const { op } = message
      if (!op.cells.every((x) => fits(document.grids, x))) return guest.peer.close()
      document.whenFree(() => {
        if (this.document !== document) return
        document.apply(op)
        this.spread(op, guest)
        guest.peer.send({ type: 'ack' })
        this.tidy(op)
      })
    }
  }

  private spread(op: Op, from?: Guest) {
    const others = [...this.guests.values()].filter((x) => x.hasMap && x !== from)
    if (!others.length) return
    const made = encode({ type: 'op', op })
    for (const { peer } of others) peer.pass(made)
  }

  /**
   * Two people can each do something that is fine by itself, but not together: a wire to what someone else just
   * deleted, or rules for the map from both. The newest stays.
   */
  private tidy(op: Op) {
    const document = this.document!
    if (!op.items.some((x) => (x.kind === 'logic' && x.after) || (x.kind === 'objects' && !x.after))) return
    const slots = new Map<string, number>()
    for (const { kind, key, after } of op.items) if (kind === 'logic' && after) for (const slot of slotOf(after as LogicItem)) slots.set(slot, key)
    const gone = [...document.logic.values()].filter((item) => {
      if (item.kind === 'wire' && !(document.objects.has(item.from) && document.objects.has(item.to))) return true
      if (item.kind === 'options' && !document.objects.has(item.object)) return true
      return slotOf(item).some((x) => slots.has(x) && slots.get(x) !== item.key)
    })
    if (!gone.length) return
    const rest: Op = { items: gone.map(({ key }) => ({ kind: 'logic', key, after: null })), cells: [] }
    document.apply(rest)
    this.spread(rest)
  }

  private tellPeople() {
    const people = [cleanAbout(this.about, HOST), ...[...this.guests.values()].filter((x) => x.hasMap).map((x) => ({ ...x.person }))]
    this.people.value = people
    const made = encode({ type: 'people', people })
    for (const { hasMap, peer } of this.guests.values()) if (hasMap) peer.pass(made)
  }

  // ---------- Joining ----------

  /** `open` shows the map. What others change meanwhile waits for it. */
  async join(token: string, open: (map: Joined) => Promise<MapDocument | null>, onProgress: (text: string, part: number) => void) {
    this.leave()
    this.problem.value = ''
    checkBrowser()
    const round = this.round
    const [room, lock] = await Promise.all([roomOf(token), lockOf(token)])
    if (round !== this.round) return
    let isReady = false
    let isConnected = false
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await new Promise<void>((resolve, reject) => {
        this.stopJoining = reject
        timer = setTimeout(() => reject(new Error(NOT_REACHED)), PATIENCE)
        const socket = (this.relay = new WebSocket(`${RELAY}/guest/${room}`))
        socket.binaryType = 'arraybuffer'
        let sealing: Promise<void> = Promise.resolve()
        let opening: Promise<void> = Promise.resolve()
        const peer = (this.host = new Peer(
          {
            onSignal: (signal) => {
              sealing = sealing.then(async () => {
                const data = await lock.close(signal)
                if (socket.readyState === WebSocket.OPEN) socket.send(data)
              })
            },
            onOpen: () => {
              clearTimeout(timer)
              isConnected = true
              // The relay has done its part.
              socket.close()
              onProgress('Getting the map', 0)
              peer.send({ type: 'hello', version: VERSION, about: this.about })
            },
            onProgress: (part) => !isReady && onProgress('Getting the map', part),
            onMessage: async (message) => {
              if (round !== this.round) return
              if (message.type === 'refused') return reject(new Error(message.reason === 'full' ? `This map already has ${MAX_GUESTS} guests.` : 'You and the host have different versions of the editor. Reload the page on both sides, or update the app.'))
              if (message.type !== 'map') return this.fromHost(message)
              if (isReady) return
              onProgress('Opening the map', 0)
              const document = await open({ name: message.name, lists: message.lists, file: new File([message.file], `${message.name}.map`) })
              if (round !== this.round) return
              if (!document) return reject(new Error('The map couldn’t be shown.'))
              isReady = true
              this.document = document
              this.me.value = message.you
              this.role.value = 'guest'
              document.onOp = (op) => {
                this.pending.push(op)
                peer.send({ type: 'op', op })
              }
              this.startPacing()
              resolve()
            },
            onClose: () => {
              reject(new Error(isConnected ? 'The connection ended before the whole map was here. Try the link again.' : NOT_REACHED))
              if (round !== this.round || !isReady) return
              this.leave()
              this.problem.value = 'The connection to the host ended. The map is still here, as your own copy.'
            },
          },
          false,
          LARGEST_MAP
        ))
        socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
          if (typeof data === 'string') return
          // How the relay says why it is about to close. Everything locked is longer.
          if (data.byteLength === 2) return reject(new Error(REASONS[new DataView(data).getUint16(0, true)] ?? 'The relay ended the connection. Try again.'))
          opening = opening.then(async () => peer.signal((await lock.open(new Uint8Array(data))) as Signal)).catch(() => {})
        }
        socket.onclose = () => !peer.isOpen && !isReady && void opening.then(() => setTimeout(() => !peer.isOpen && reject(new Error('The relay that connects people didn’t answer. Check your internet connection.')), 3000))
      })
    } catch (ex) {
      if (round === this.round) this.leave()
      throw ex
    } finally {
      clearTimeout(timer)
      this.stopJoining = null
    }
  }

  private fromHost(message: Message) {
    const { document } = this
    if (message.type === 'people') this.people.value = message.people
    else if (message.type === 'place') this.onPlace?.(message.id, message.place)
    else if (message.type === 'chat') {
      const text = cleanText(message.text)
      if (text) this.addLine(message.id, text)
    }
    if (!document) return
    // Both wait for an open step, so they stay in order: what is confirmed says which changes came before it.
    if (message.type === 'ack') document.whenFree(() => void (this.document === document && this.pending.shift()))
    else if (message.type === 'op') {
      if (!message.op.cells.every((x) => fits(document.grids, x))) return this.host?.close()
      document.whenFree(() => this.document === document && document.apply(message.op, this.pending))
    }
  }

  // ---------- Both ----------

  /** Everyone keeps the map as it is. */
  leave() {
    this.round++
    clearInterval(this.timer)
    clearInterval(this.pacing)
    this.places.clear()
    if (this.document) this.document.onOp = null
    this.document = this.lock = null
    this.role.value = 'none'
    this.isReachable.value = false
    this.link.value = ''
    this.people.value = []
    this.chat.value = []
    this.unread.value = 0
    this.pending = []
    const { relay, host } = this
    this.relay = this.host = null
    relay?.close()
    host?.close()
    const guests = [...this.guests.values()]
    this.guests.clear()
    for (const { peer } of guests) peer.close()
    this.stopJoining?.(new DOMException('Stopped', 'AbortError'))
  }
}

function load(key: string) {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Then it's asked for again next time.
  }
}

function checkBrowser() {
  if (!globalThis.crypto?.subtle) throw new Error('Sharing needs this page to be on https.')
  if (typeof RTCPeerConnection === 'undefined') throw new Error('This browser can’t connect directly to others, or an extension keeps it from doing so.')
}
