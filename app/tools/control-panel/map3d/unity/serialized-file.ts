import { BinaryStream, cstringAt } from './binary-stream'
import { commonString } from './common-strings'
import { buildTypeTree, type FlatNode, type TypeTreeNode, TypeTreeReader } from './type-tree'

export interface SerializedType {
  classID: number
  scriptTypeIndex: number
  tree: TypeTreeNode | null
}

export interface ObjectInfo {
  index: number
  pathID: bigint
  /** Absolute offset of the object's data inside the serialized file. */
  byteStart: number
  byteSize: number
  typeIndex: number
  classID: number
}

export interface ScriptTypeRef {
  fileIndex: number
  pathID: bigint
}

export interface PPtr {
  m_FileID: number
  m_PathID: bigint
}

export type RangeReader = (offset: number, length: number) => Promise<Uint8Array>

/** Files at or below this size are read into memory whole (scene files are read densely). */
const PRELOAD_LIMIT = 40 * 1024 * 1024
const PAGE_SIZE = 2 * 1024 * 1024
/** Pages kept in memory, over all files of a worker. */
const MAX_PAGES = 48

/** Every reader's cached pages, least recently used first, with how to drop each. */
const recentPages = new Map<Promise<Uint8Array>, () => void>()

function keepPage(page: Promise<Uint8Array>, drop: () => void) {
  recentPages.delete(page)
  recentPages.set(page, drop)
  if (recentPages.size > MAX_PAGES) {
    const [oldest, dropOldest] = recentPages.entries().next().value!
    recentPages.delete(oldest)
    dropOldest()
  }
}

/**
 * Serves reads of a large file through fixed-size pages, so walking thousands of small,
 * neighbouring objects (a prefab's GameObjects/Transforms) costs a few big reads instead of thousands.
 */
class PagedReader {
  private readonly pages = new Map<number, Promise<Uint8Array>>()

  constructor(
    private readonly size: number,
    private readonly readRange: RangeReader
  ) {}

  async read(offset: number, length: number): Promise<Uint8Array> {
    if (length > PAGE_SIZE / 2) {
      return this.readRange(offset, length)
    }
    const first = Math.floor(offset / PAGE_SIZE)
    const last = Math.floor((offset + length - 1) / PAGE_SIZE)
    if (first === last) {
      const page = await this.page(first)
      const start = offset - first * PAGE_SIZE
      return page.subarray(start, start + length)
    }
    const out = new Uint8Array(length)
    let written = 0
    for (let p = first; p <= last; p++) {
      const page = await this.page(p)
      const start = Math.max(0, offset - p * PAGE_SIZE)
      const end = Math.min(page.length, offset + length - p * PAGE_SIZE)
      out.set(page.subarray(start, end), written)
      written += end - start
    }
    return out
  }

  private page(index: number): Promise<Uint8Array> {
    let page = this.pages.get(index)
    if (!page) {
      const start = index * PAGE_SIZE
      page = this.readRange(start, Math.min(PAGE_SIZE, this.size - start))
      this.pages.set(index, page)
    }
    keepPage(page, () => this.pages.delete(index))
    return page
  }
}

/**
 * A Unity SerializedFile (the CAB-… / BuildPlayer-… nodes inside bundles), v22+ with type trees.
 * Object tables are kept in typed arrays: content.bundle alone lists ~700k objects.
 */
export class SerializedFile {
  readonly name: string
  readonly unityVersion: string
  readonly types: SerializedType[]
  readonly scriptTypes: ScriptTypeRef[]
  readonly externals: string[]
  readonly objectCount: number
  private readonly pathIDs: BigInt64Array
  private readonly byteStarts: Float64Array
  private readonly byteSizes: Uint32Array
  private readonly typeIndices: Int32Array
  private readonly sorted: boolean
  private lookup: Map<bigint, number> | null = null
  private readonly readRange: RangeReader
  private readonly whole: Uint8Array | null

  private constructor(init: {
    name: string
    unityVersion: string
    types: SerializedType[]
    scriptTypes: ScriptTypeRef[]
    externals: string[]
    pathIDs: BigInt64Array
    byteStarts: Float64Array
    byteSizes: Uint32Array
    typeIndices: Int32Array
    readRange: RangeReader
    whole: Uint8Array | null
  }) {
    this.name = init.name
    this.unityVersion = init.unityVersion
    this.types = init.types
    this.scriptTypes = init.scriptTypes
    this.externals = init.externals
    this.pathIDs = init.pathIDs
    this.byteStarts = init.byteStarts
    this.byteSizes = init.byteSizes
    this.typeIndices = init.typeIndices
    this.readRange = init.readRange
    this.whole = init.whole
    this.objectCount = init.pathIDs.length
    let sorted = true
    for (let i = 1; i < this.pathIDs.length; i++) {
      if (this.pathIDs[i] <= this.pathIDs[i - 1]) {
        sorted = false
        break
      }
    }
    this.sorted = sorted
  }

  static async open(name: string, size: number, readRange: RangeReader): Promise<SerializedFile> {
    let whole: Uint8Array | null = null
    let read: RangeReader
    if (size <= PRELOAD_LIMIT) {
      const bytes = await readRange(0, size)
      whole = bytes
      read = async (offset, length) => bytes.subarray(offset, offset + length)
    } else {
      const paged = new PagedReader(size, readRange)
      read = (offset, length) => paged.read(offset, length)
    }

    const header = new BinaryStream(await readRange(0, 48), false)
    header.skip(8) // legacy metadata size + file size
    const version = header.u32()
    header.skip(4) // legacy data offset
    if (version < 22) {
      throw new Error(`${name}: serialized file version ${version} is too old (need 22+)`)
    }
    const endianness = header.u8()
    header.skip(3)
    const metadataSize = header.u32()
    header.i64n() // file size
    const dataOffset = header.i64n()
    header.skip(8)

    const r = new BinaryStream(await readRange(header.position, metadataSize), endianness === 0)
    const unityVersion = r.cstring()
    r.i32() // target platform
    const typeTreeEnabled = r.bool()

    const readType = (isRefType: boolean): SerializedType => {
      const classID = r.i32()
      r.bool() // is stripped
      const scriptTypeIndex = r.i16()
      if ((isRefType && scriptTypeIndex >= 0) || classID < 0 || classID === 114) {
        r.skip(16) // script id
      }
      r.skip(16) // old type hash
      let tree: TypeTreeNode | null = null
      if (typeTreeEnabled) {
        const nodeCount = r.i32()
        const stringBufferSize = r.i32()
        const nodeBytes = r.read(nodeCount * 32)
        const strings = r.read(stringBufferSize)
        const nv = new DataView(nodeBytes.buffer, nodeBytes.byteOffset, nodeBytes.byteLength)
        const le = r.littleEndian
        const str = (offset: number) => ((offset & 0x80000000) !== 0 ? commonString(offset & 0x7fffffff) : cstringAt(strings, offset))
        const flat: FlatNode[] = new Array(nodeCount)
        for (let i = 0; i < nodeCount; i++) {
          const o = i * 32
          flat[i] = {
            level: nodeBytes[o + 2],
            type: str(nv.getUint32(o + 4, le)),
            name: str(nv.getUint32(o + 8, le)),
            byteSize: nv.getInt32(o + 12, le),
            metaFlag: nv.getInt32(o + 20, le),
          }
        }
        tree = nodeCount > 0 ? buildTypeTree(flat) : null
        if (isRefType) {
          r.cstring()
          r.cstring()
          r.cstring()
        } else {
          const dependencyCount = r.i32()
          r.skip(dependencyCount * 4)
        }
      }
      return { classID, scriptTypeIndex, tree }
    }

    const typeCount = r.i32()
    const types: SerializedType[] = []
    for (let i = 0; i < typeCount; i++) {
      types.push(readType(false))
    }

    const objectCount = r.i32()
    const pathIDs = new BigInt64Array(objectCount)
    const byteStarts = new Float64Array(objectCount)
    const byteSizes = new Uint32Array(objectCount)
    const typeIndices = new Int32Array(objectCount)
    for (let i = 0; i < objectCount; i++) {
      r.align(4)
      pathIDs[i] = r.i64()
      byteStarts[i] = r.i64n() + dataOffset
      byteSizes[i] = r.u32()
      typeIndices[i] = r.i32()
    }

    const scriptCount = r.i32()
    const scriptTypes: ScriptTypeRef[] = []
    for (let i = 0; i < scriptCount; i++) {
      const fileIndex = r.i32()
      r.align(4)
      scriptTypes.push({ fileIndex, pathID: r.i64() })
    }

    const externalCount = r.i32()
    const externals: string[] = []
    for (let i = 0; i < externalCount; i++) {
      r.cstring()
      r.skip(16 + 4) // guid + type
      externals.push(r.cstring())
    }

    return new SerializedFile({ name, unityVersion, types, scriptTypes, externals, pathIDs, byteStarts, byteSizes, typeIndices, readRange: read, whole })
  }

  get isPreloaded() {
    return this.whole !== null
  }

  objectAt(index: number): ObjectInfo {
    const typeIndex = this.typeIndices[index]
    return {
      index,
      pathID: this.pathIDs[index],
      byteStart: this.byteStarts[index],
      byteSize: this.byteSizes[index],
      typeIndex,
      classID: this.types[typeIndex]?.classID ?? -1,
    }
  }

  classIDAt(index: number) {
    return this.types[this.typeIndices[index]]?.classID ?? -1
  }

  indexOf(pathID: bigint): number {
    if (this.sorted) {
      let lo = 0
      let hi = this.pathIDs.length - 1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        const v = this.pathIDs[mid]
        if (v === pathID) {
          return mid
        }
        if (v < pathID) {
          lo = mid + 1
        } else {
          hi = mid - 1
        }
      }
      return -1
    }
    if (!this.lookup) {
      this.lookup = new Map()
      for (let i = 0; i < this.pathIDs.length; i++) {
        this.lookup.set(this.pathIDs[i], i)
      }
    }
    return this.lookup.get(pathID) ?? -1
  }

  getObject(pathID: bigint): ObjectInfo | undefined {
    const index = this.indexOf(pathID)
    return index >= 0 ? this.objectAt(index) : undefined
  }

  /** Every object of a class, e.g. all Transforms (4) of a scene. */
  *objectsOfClass(classID: number): Generator<ObjectInfo> {
    for (let i = 0; i < this.objectCount; i++) {
      if (this.classIDAt(i) === classID) {
        yield this.objectAt(i)
      }
    }
  }

  async readRaw(info: ObjectInfo): Promise<Uint8Array> {
    return this.readRange(info.byteStart, info.byteSize)
  }

  async read<T = any>(info: ObjectInfo): Promise<T> {
    const tree = this.types[info.typeIndex]?.tree
    if (!tree) {
      throw new Error(`${this.name}: no type tree for class ${info.classID}`)
    }
    const bytes = this.whole ? this.whole.subarray(info.byteStart, info.byteStart + info.byteSize) : await this.readRange(info.byteStart, info.byteSize)
    return new TypeTreeReader(bytes).read(tree)
  }

  /**
   * Reads leading fields only, stopping after `lastField`. Bytes are fetched in growing windows,
   * so e.g. a Shader's name (in m_ParsedForm) never pulls in its megabytes of compiled programs.
   */
  async readUntil<T = any>(info: ObjectInfo, lastField: string): Promise<T> {
    const tree = this.types[info.typeIndex]?.tree
    if (!tree) {
      throw new Error(`${this.name}: no type tree for class ${info.classID}`)
    }
    let window = Math.min(info.byteSize, 64 * 1024)
    for (;;) {
      const bytes = this.whole ? this.whole.subarray(info.byteStart, info.byteStart + info.byteSize) : await this.readRange(info.byteStart, window)
      try {
        return new TypeTreeReader(bytes).readUntil(tree, lastField)
      } catch (ex) {
        if (this.whole || window >= info.byteSize || !(ex instanceof RangeError)) {
          throw ex
        }
        window = Math.min(info.byteSize, window * 4)
      }
    }
  }

  /** The MonoScript reference behind a MonoBehaviour, from the file's script table (no object read). */
  scriptOf(info: ObjectInfo): ScriptTypeRef | null {
    const type = this.types[info.typeIndex]
    if (!type || type.scriptTypeIndex < 0) {
      return null
    }
    return this.scriptTypes[type.scriptTypeIndex] ?? null
  }
}
