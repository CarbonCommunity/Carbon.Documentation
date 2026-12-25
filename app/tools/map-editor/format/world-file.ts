import { StreamPacker, unpackStream } from './lz4'
import type { PackCrew } from './pack-crew'
import { ProtoReader, ProtoWriter } from './protobuf'

/** Newest version of the format. Files before it have no time in them. */
export const FILE_VERSION = 10
const FIRST_WITH_TIME = 10
const OLDEST = 9

export type Vec3 = [x: number, y: number, z: number]

/** One of the grids of a map: heights, ground, biomes and so on. */
export interface FileMap {
  name: string
  data: Uint8Array
}

/** Everything placed on a map, in flat arrays: big maps have hundreds of thousands. */
export interface FileObjects {
  count: number
  ids: Uint32Array
  /** Position, rotation in degrees and scale: nine numbers each. */
  places: Float32Array
  /** Which of `categories` each one is in. */
  category: Uint16Array
  categories: string[]
}

export interface FilePath {
  name: string
  spline: boolean
  start: boolean
  end: boolean
  width: number
  innerPadding: number
  outerPadding: number
  innerFade: number
  outerFade: number
  randomScale: number
  meshOffset: number
  terrainOffset: number
  splat: number
  topology: number
  hierarchy: number
  nodes: Vec3[]
}

export interface WorldFile {
  version: number
  /** When the map was made, in ms since 1970. */
  time: number
  size: number
  maps: FileMap[]
  objects: FileObjects
  paths: FilePath[]
  /** The names of what is in the file and isn't known here. */
  unknown?: string[]
}

const FIELDS = 9

/** Grows as it fills: how many there are is only known at the end. */
class ObjectList {
  count = 0
  ids = new Uint32Array(4096)
  places = new Float32Array(4096 * FIELDS)
  category = new Uint16Array(4096)
  readonly categories: string[] = []
  private readonly known = new Map<string, number>()

  add() {
    if (this.count === this.ids.length) {
      const grow = <T extends Uint32Array | Float32Array | Uint16Array>(from: T): T => {
        const to = new (from.constructor as new (length: number) => T)(from.length * 2)
        to.set(from)
        return to
      }
      this.ids = grow(this.ids)
      this.places = grow(this.places)
      this.category = grow(this.category)
    }
    return this.count++
  }

  categoryIndex(name: string) {
    let index = this.known.get(name)
    if (index === undefined) {
      index = this.categories.push(name) - 1
      this.known.set(name, index)
    }
    return index
  }

  done(): FileObjects {
    const { count, categories } = this
    return { count, ids: this.ids.slice(0, count), places: this.places.slice(0, count * FIELDS), category: this.category.slice(0, count), categories }
  }
}

function readVector(read: ProtoReader, out: Float32Array | number[], at: number) {
  read.message((tag) => {
    if (tag === 13) out[at] = read.float()
    else if (tag === 21) out[at + 1] = read.float()
    else if (tag === 29) out[at + 2] = read.float()
    else read.skip(tag)
  })
}

function readPath(read: ProtoReader): FilePath {
  const path: FilePath = { name: '', spline: false, start: false, end: false, width: 0, innerPadding: 0, outerPadding: 0, innerFade: 0, outerFade: 0, randomScale: 0, meshOffset: 0, terrainOffset: 0, splat: 0, topology: 0, hierarchy: 0, nodes: [] }
  read.message((tag) => {
    switch (tag) {
      case 10: path.name = read.string(); break
      case 16: path.spline = read.bool(); break
      case 24: path.start = read.bool(); break
      case 32: path.end = read.bool(); break
      case 45: path.width = read.float(); break
      case 53: path.innerPadding = read.float(); break
      case 61: path.outerPadding = read.float(); break
      case 69: path.innerFade = read.float(); break
      case 77: path.outerFade = read.float(); break
      case 85: path.randomScale = read.float(); break
      case 93: path.meshOffset = read.float(); break
      case 101: path.terrainOffset = read.float(); break
      case 104: path.splat = read.int32(); break
      case 112: path.topology = read.int32(); break
      case 128: path.hierarchy = read.int32(); break
      case 122: {
        const node: Vec3 = [0, 0, 0]
        readVector(read, node, 0)
        path.nodes.push(node)
        break
      }
      default: read.skip(tag)
    }
  })
  return path
}

export async function readWorld(file: Uint8Array, crew: PackCrew, onProgress?: (part: number) => void): Promise<WorldFile> {
  if (file.length < 12) throw new Error('This isn’t a map file.')
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const version = view.getUint32(0, true)
  if (version < OLDEST || version > FILE_VERSION) throw new Error(version > FILE_VERSION && version < 100 ? `This map is saved in version ${version} of the format, which is newer than this editor.` : version < OLDEST && version > 0 ? `This map is saved in version ${version} of the format, which is too old for the game as well.` : 'This isn’t a map file.')
  const hasTime = version >= FIRST_WITH_TIME
  const time = hasTime ? Number(view.getBigInt64(4, true)) : 0
  const read = new ProtoReader(await unpackStream(file, hasTime ? 12 : 4, crew, onProgress))
  const objects = new ObjectList()
  const world: Omit<WorldFile, 'objects'> = { version, time, size: 0, maps: [], paths: [] }
  while (read.hasMore) {
    const tag = read.varint()
    if (tag === 8) world.size = read.varint()
    else if (tag === 18) {
      const map: FileMap = { name: '', data: new Uint8Array() }
      read.message((inner) => {
        if (inner === 10) map.name = read.string()
        // A copy, so it can be handed on by itself.
        else if (inner === 18) map.data = read.data().slice()
        else read.skip(inner)
      })
      world.maps.push(map)
    } else if (tag === 26) {
      const i = objects.add()
      const at = i * FIELDS
      let category = ''
      read.message((inner) => {
        if (inner === 10) category = read.string()
        else if (inner === 16) objects.ids[i] = read.varint()
        else if (inner === 26) readVector(read, objects.places, at)
        else if (inner === 34) readVector(read, objects.places, at + 3)
        else if (inner === 42) readVector(read, objects.places, at + 6)
        else read.skip(inner)
      })
      objects.category[i] = objects.categoryIndex(category)
    } else if (tag === 34) world.paths.push(readPath(read))
    else read.skip(tag)
  }
  if (!world.size) throw new Error('This map has no size.')
  return { ...world, objects: objects.done() }
}

/** Hands on the whole file in parts, in order, with how much of the map is in each. */
export async function writeWorld(world: WorldFile, crew: PackCrew, take: (parts: Uint8Array[], size: number) => Promise<void> | void) {
  const hasTime = world.version >= FIRST_WITH_TIME
  const head = new Uint8Array(hasTime ? 12 : 4)
  const view = new DataView(head.buffer)
  view.setUint32(0, world.version, true)
  if (hasTime) view.setBigInt64(4, BigInt(Math.round(world.time)), true)

  await take([head], 0)
  const packer = new StreamPacker(crew, take)
  const write = new ProtoWriter()
  const inner = new ProtoWriter()
  const vector = new ProtoWriter()
  const writeVector = (to: ProtoWriter, tag: number, x: number, y: number, z: number) => {
    vector.floatUnlessZero(13, x)
    vector.floatUnlessZero(21, y)
    vector.floatUnlessZero(29, z)
    to.message(tag, vector)
  }

  write.varint(8)
  write.varint(world.size)
  await packer.write(write.take())
  for (const { name, data } of world.maps) {
    // The data goes straight to the packer: it can be over a hundred megabytes.
    inner.string(10, name)
    inner.varint(18)
    inner.varint(data.length)
    const start = inner.take()
    write.varint(18)
    write.varint(start.length + data.length)
    await packer.write(write.take())
    await packer.write(start)
    await packer.write(data)
  }
  const { count, ids, places, category, categories } = world.objects
  for (let i = 0; i < count; i++) {
    const at = i * FIELDS
    inner.string(10, categories[category[i]])
    inner.varint(16)
    inner.varint(ids[i])
    for (let k = 0; k < 3; k++) writeVector(inner, 26 + k * 8, places[at + k * 3], places[at + k * 3 + 1], places[at + k * 3 + 2])
    write.message(26, inner)
    if (write.length > 65536) await packer.write(write.take())
  }
  for (const path of world.paths) {
    inner.string(10, path.name)
    inner.bool(16, path.spline)
    inner.bool(24, path.start)
    inner.bool(32, path.end)
    inner.floatUnlessZero(45, path.width)
    inner.floatUnlessZero(53, path.innerPadding)
    inner.floatUnlessZero(61, path.outerPadding)
    inner.floatUnlessZero(69, path.innerFade)
    inner.floatUnlessZero(77, path.outerFade)
    inner.floatUnlessZero(85, path.randomScale)
    inner.floatUnlessZero(93, path.meshOffset)
    inner.floatUnlessZero(101, path.terrainOffset)
    inner.int32UnlessZero(104, path.splat)
    inner.int32UnlessZero(112, path.topology)
    for (const [x, y, z] of path.nodes) writeVector(inner, 122, x, y, z)
    inner.int32UnlessZero(128, path.hierarchy)
    write.message(34, inner)
  }
  await packer.write(write.take())
  await packer.finish()
}
