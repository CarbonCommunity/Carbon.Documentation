import type { PlayerPlace } from '../../control-panel/map3d/render/other-players'
import type { CellChange } from '../model/tiles'
import type { GridName } from '../model/grids'
import type { Kind, Op, SharedLists } from '../model/document'

/** Goes up when editors before it wouldn't understand the messages anymore. */
export const VERSION = 1

/** What people say of themselves. */
export interface About {
  name: string
  steamId?: string
  /** Short names of what their player wears. */
  worn: string[]
}

export interface Person extends About {
  id: number
}

/** What the editors tell each other. The map file and the cells of the ground follow as bytes. */
export type Message =
  | { type: 'hello'; version: number; about: About }
  | { type: 'refused'; reason: 'version' | 'full' }
  | { type: 'map'; name: string; you: number; lists: SharedLists; file: Uint8Array<ArrayBuffer> }
  | { type: 'op'; op: Op }
  /** The host has put in the oldest change of this guest that wasn't confirmed yet. */
  | { type: 'ack' }
  | { type: 'people'; people: Person[] }
  | { type: 'about'; about: About }
  /** Where someone is. From a guest it is always their own. */
  | { type: 'place'; id: number; place: PlayerPlace }
  /** What someone wrote to everyone. From a guest it is always their own. */
  | { type: 'chat'; id: number; text: string }

const HEAD = 5
const PACKED = 1
/** Below this it isn't worth it. */
const WORTH_PACKING = 1024
const NUMBERS = ['x', 'y', 'z', 'eyes', 'bump', 'yaw', 'pitch', 'vx', 'vy', 'vz', 'airTime']
const KINDS: Kind[] = ['objects', 'paths', 'logic', 'old']
const ARRAYS = { height: Int16Array, water: Int16Array, splat: Uint8Array, biome: Uint8Array, topology: Int32Array, alpha: Uint8Array } satisfies Record<GridName, unknown>

const through = async (data: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(by)).arrayBuffer())
const bytesOf = (data: CellChange['data'] | Uint8Array) => new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength)

/** The length, whether it's packed, and then the length of the JSON, the JSON and the bytes. */
export async function encode(message: Message): Promise<Uint8Array<ArrayBuffer>> {
  let head: unknown = message
  let parts: Uint8Array<ArrayBuffer>[] = []
  if (message.type === 'map') {
    const { file, ...rest } = message
    head = rest
    parts = [file]
  } else if (message.type === 'op') {
    const { items, cells } = message.op
    head = { type: 'op', items, cells: cells.map(({ grid, x, z, mask, data }) => [grid, x, z, mask.length, data.length]) }
    parts = cells.flatMap(({ mask, data }) => [bytesOf(mask), bytesOf(data)])
  }
  const json = new TextEncoder().encode(JSON.stringify(head))
  let body = new Uint8Array(4 + json.length + parts.reduce((sum, x) => sum + x.length, 0))
  new DataView(body.buffer).setUint32(0, json.length, true)
  body.set(json, 4)
  let at = 4 + json.length
  for (const part of parts) {
    body.set(part, at)
    at += part.length
  }
  // Map files already are.
  const isPacked = message.type !== 'map' && body.length > WORTH_PACKING
  if (isPacked) body = await through(body, new CompressionStream('deflate-raw'))
  const out = new Uint8Array(HEAD + body.length)
  new DataView(out.buffer).setUint32(0, body.length, true)
  out[4] = isPacked ? PACKED : 0
  out.set(body, HEAD)
  return out
}

export async function decode(whole: Uint8Array<ArrayBuffer>): Promise<Message> {
  const body = whole[4] === PACKED ? await through(whole.slice(HEAD), new DecompressionStream('deflate-raw')) : whole.subarray(HEAD)
  const length = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + length)))
  let at = 4 + length
  // Copies, as numbers of several bytes have to start at even places.
  const take = (bytes: number) => {
    if (at + bytes > body.length) throw new Error('A message is too short.')
    return body.slice(at, (at += bytes))
  }
  if (head.type === 'map') return { ...head, file: take(body.length - at) }
  if (head.type === 'place') {
    const { id, place } = head
    if (!Number.isInteger(id) || !place || NUMBERS.some((x) => !Number.isFinite(place[x]))) throw new Error('A message is about a place that doesn’t exist.')
    return head
  }
  if (head.type !== 'op') return head
  const cells = (head.cells as [GridName, number, number, number, number][]).map(([grid, x, z, maskLength, count]): CellChange => {
    if (!Object.hasOwn(ARRAYS, grid)) throw new Error('A message is about a grid that doesn’t exist.')
    const mask = take(maskLength)
    const Type = ARRAYS[grid]
    return { grid, x, z, mask, data: new Type(take(count * Type.BYTES_PER_ELEMENT).buffer) }
  })
  const items = (head.items as Op['items']).map(({ kind, key, after }) => {
    if (!KINDS.includes(kind) || !Number.isSafeInteger(key) || (after && after.key !== key)) throw new Error('A message is about something that doesn’t exist.')
    return { kind, key, after: after ?? null }
  })
  return { type: 'op', op: { items, cells } }
}

/** How long a message is in all, from its first bytes. */
export const lengthOf = (start: Uint8Array) => HEAD + new DataView(start.buffer, start.byteOffset, start.byteLength).getUint32(0, true)
