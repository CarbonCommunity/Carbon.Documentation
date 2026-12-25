import { prefabId } from '../../server/protocol'
import { ProtoReader } from '../format/protobuf'
import type { FileMap, Vec3 } from '../format/world-file'
import type { MapObject } from './objects'

/**
 * What RustEdit keeps in a map for its own extension. The wires in it name the things they connect by prefab and
 * place, so they have to follow when something is moved here, and go with what is deleted.
 */
export interface RustEditData extends FileMap {
  key: number
  /** The things with wires or settings. Only the wires go by places, the rest is as good as it was. */
  things?: OldThing[]
}

/** Something RustEdit has wires or settings for. */
export interface OldThing {
  /** The same for everyone who edits the map: the key of the data it is in, and its place there. */
  id: string
  path: string
  prefab: number
  position: Vec3
  text: string
}

/** Which one of them an object is. Copies that were made together have the same set, so their wires stay among them. */
export interface OldLink {
  thing: OldThing
  set: number
}

const WIRES = 'rustedit:ioentitydata'
/** RustEdit 2 has everything in one. */
export const SECOND = 'rustedit'
/** What building blocks are made of, the only one with a plain name. */
export const BLOCKS = 'buildingblocks'
const THING = /<SerializedIOEntity>[^]*?<\/SerializedIOEntity>/g
const END = /<SerializedConnectionData>[^]*?<\/SerializedConnectionData>/g
const PATH = /<fullPath>([^<]*)</
const PLACE = /<position>\s*<x>([^<]*)<\/x>\s*<y>([^<]*)<\/y>\s*<z>([^<]*)<\/z>/
const NOTHING = '<SerializedConnectionData xsi:nil="true" />'

export const textOf = ({ data }: FileMap) => new TextDecoder().decode(data)
export const isRustEdit = ({ name }: FileMap) => name === SECOND || name === BLOCKS || name.startsWith('rustedit:')

const LETTERS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const plain = (text: string) => text.replace(/&(?:(\w+)|#(\d+)|#x([\da-f]+));/gi, (all, name, code, hex) => (name ? LETTERS[name] ?? all : String.fromCodePoint(code ? Number(code) : parseInt(hex, 16))))

export function placeIn(text: string): Vec3 | null {
  const found = text.match(PLACE)
  return found && [Math.fround(Number(found[1])), Math.fround(Number(found[2])), Math.fround(Number(found[3]))]
}

const pathIn = (text: string) => plain(text.match(PATH)?.[1] ?? '')
const idOf = (prefab: number, [x, y, z]: Vec3) => `${prefab}|${x}|${y}|${z}`
const isAt = ({ prefab, position }: MapObject, thing: OldThing) => prefab === thing.prefab && position.every((v, i) => Math.fround(v) === thing.position[i])

/** Prefabs by path: the same few hundred come up thousands of times. */
function prefabIds() {
  const known = new Map<string, number>()
  return (path: string) => known.get(path) ?? known.set(path, prefabId(path)).get(path)!
}

function thingsIn(map: RustEditData) {
  const id = prefabIds()
  return [...textOf(map).matchAll(THING)].flatMap(([all], i): OldThing[] => {
    const path = pathIn(all)
    const position = placeIn(all)
    return path && position ? [{ id: `${map.key}|${i}`, path, prefab: id(path), position, text: all }] : []
  })
}

/** Finds the objects RustEdit's wires are about, right after a map was read. */
export function linkThings(map: RustEditData, objects: MapObject[]) {
  if (map.name !== WIRES) return
  map.things = thingsIn(map)
  const free = new Map<string, OldThing[]>()
  for (const x of map.things) {
    const id = idOf(x.prefab, x.position)
    free.set(id, [...(free.get(id) ?? []), x])
  }
  const prefabs = new Set(map.things.map((x) => x.prefab))
  for (const object of objects) {
    const thing = prefabs.has(object.prefab) && free.get(idOf(object.prefab, object.position))?.shift()
    if (thing) object.old = { thing, set: 0 }
  }
  map.things = map.things.filter((x) => !free.get(idOf(x.prefab, x.position))?.includes(x))
}

/** The same data for someone who joins, where the things are known already. */
export function sameThings(map: RustEditData, ids: string[]): RustEditData {
  const known = new Set(ids)
  return { ...map, things: thingsIn(map).filter((x) => known.has(x.id)) }
}

/** The objects there are for each of the things, by set. */
export function setsOf({ things }: RustEditData, objects: Iterable<MapObject>) {
  const known = new Set(things)
  const sets = new Map<number, Map<OldThing, MapObject>>([[0, new Map()]])
  for (const object of objects) {
    const { old } = object
    // From another map, or turned into something else.
    if (!old || !known.has(old.thing) || object.prefab !== old.thing.prefab) continue
    if (!sets.has(old.set)) sets.set(old.set, new Map())
    sets.get(old.set)!.set(old.thing, object)
  }
  return sets
}

export interface OldWire {
  thing: OldThing
  /** The socket on the other side. */
  socket: number
}

/** What each output of a thing leads to. The list of inputs has no numbers for the other side, so it only is there to be kept in step. */
export function outputsOf(thing: OldThing, find: (path: string, position: Vec3) => OldThing | undefined): (OldWire | null)[] {
  const text = thing.text.match(/<outputs>([^]*?)<\/outputs>/)?.[1] ?? ''
  return [...text.matchAll(/<SerializedConnectionData(?:\s[^>]*\/>|>([^]*?)<\/SerializedConnectionData>)/g)].map(([, end]) => {
    const position = end && placeIn(end)
    const other = position && find(pathIn(end), position)
    return other ? { thing: other, socket: Number(end.match(/<connectedTo>(-?\d+)</)?.[1] ?? 0) } : null
  })
}

/** Finds a thing by how the wires name it. */
export function finderOf(things: OldThing[]) {
  const id = prefabIds()
  const all = new Map<string, OldThing>()
  for (const x of things) if (!all.has(idOf(x.prefab, x.position))) all.set(idOf(x.prefab, x.position), x)
  return (path: string, position: Vec3) => all.get(idOf(id(path), position))
}

const number = (value: number) => String(Number(Math.fround(value).toPrecision(9)))
const placed = (text: string, [x, y, z]: Vec3) => text.replace(PLACE, (all) => {
  const values = [x, y, z].map(number)
  return all.replace(/<([xyz])>[^<]*</g, (_, axis) => `<${axis}>${values['xyz'.indexOf(axis)]}<`)
})

/** The same data for where everything is now. What didn't change stays as RustEdit wrote it, to the letter. */
export function followed(map: RustEditData, objects: Iterable<MapObject>): FileMap {
  const { name, data, things } = map
  if (!things?.length) return { name, data }
  const sets = setsOf(map, objects)
  const first = sets.get(0)!
  const isSame = (thing: OldThing) => !!first.get(thing) && isAt(first.get(thing)!, thing)
  if (sets.size === 1 && things.every(isSame)) return { name, data }

  const find = finderOf(things)
  const write = (thing: OldThing, set: Map<OldThing, MapObject>) => {
    const ends = thing.text.replace(END, (all) => {
      const place = placeIn(all)
      const other = place && find(pathIn(all), place)
      // Never was on the map, so it isn't this editor's to change.
      if (!other) return all
      const object = set.get(other)
      if (!object) return NOTHING
      return isAt(object, other) ? all : placed(all, object.position)
    })
    const object = set.get(thing)!
    return isAt(object, thing) ? ends : placed(ends, object.position)
  }
  let next = 0
  let text = textOf(map).replace(/\s*<SerializedIOEntity>[^]*?<\/SerializedIOEntity>/g, (all) => {
    const start = all.indexOf('<')
    const thing = things[next]
    if (thing?.text !== all.slice(start)) return all
    next++
    return first.has(thing) ? all.slice(0, start) + write(thing, first) : ''
  })
  const copies = [...sets].flatMap(([set, all]) => (set ? [...all.keys()].map((x) => `\n    ${write(x, all)}`) : []))
  if (copies.length) text = text.replace(/\s*<\/entities>|<entities\s*\/>/, (all) => (all.includes('/entities>') ? copies.join('') + all : `<entities>${copies.join('')}\n  </entities>`))
  return { name, data: new TextEncoder().encode(text) }
}

/** The parts RustEdit 2 has its data in, by name. */
export function partsOf({ data }: FileMap) {
  const parts = new Map<string, Uint8Array>()
  try {
    const reader = new ProtoReader(data)
    while (reader.hasMore) {
      const tag = reader.varint()
      if (tag !== 34) reader.skip(tag)
      else {
        let name = ''
        let part = new Uint8Array()
        reader.message((x) => {
          if (x === 10) name = reader.string()
          else if (x === 18) part = new Uint8Array(reader.data())
          else reader.skip(x)
        })
        parts.set(name, part)
      }
    }
  } catch {
    // A newer kind that is written in some other way.
  }
  return parts
}
