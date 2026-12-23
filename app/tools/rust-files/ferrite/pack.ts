import type { ByteSource } from '../unity/source'
import { Records } from './binary'

export const CONTENT_PACK = 'client.fpack'

/** The files next to the pack, by their path from it ("store/prefab/0407.fblk"). Null for one that isn't there. */
export type ContentStore = (path: string) => Promise<ByteSource | null>

/** What an entry of the pack holds. The store has a folder for each. */
export const enum Kind {
  Prefab = 1,
  Scene = 2,
  Data = 3,
  Model = 5,
  Mesh = 6,
  ScriptIndex = 8,
  Clip = 9,
  Text = 12,
  RenderMesh = 13,
  GpuTexture = 14,
  RenderMaterial = 15,
  Sound = 16,
  Video = 23,
}

export const KIND_FOLDERS: Partial<Record<number, string>> = {
  [Kind.Prefab]: 'prefab',
  [Kind.Scene]: 'scene',
  [Kind.Data]: 'data',
  [Kind.Model]: 'model',
  [Kind.Mesh]: 'mesh',
  [Kind.ScriptIndex]: 'script-index',
  [Kind.Clip]: 'clip',
  [Kind.RenderMesh]: 'render-mesh',
  [Kind.GpuTexture]: 'gpu-texture',
  [Kind.RenderMaterial]: 'render-material',
  [Kind.Sound]: 'audio-clip',
}

const MAGIC = 0x4b415046 // "FPAK"
const VERSION = 6
const HEADER_SIZE = 144
const ENTRY_SIZE = 120
/** Entries read at a time, so the table never sits in memory twice. */
const ENTRIES_PER_READ = 65536
const TOMBSTONE = 1
/** Where a blob is: a numbered file of its kind, inside the pack, or a file of its own. */
const FIRST_NON_BUCKET = 0x1000000
const IN_PACK = 0xfffffffe
const OWN_FILE = 0xffffffff
const MAX_OPEN = 512

/**
 * client.fpack: the list of everything a Ferrite client has, sorted by Unity GUID and object id. The
 * content itself is in the store folder beside it.
 */
export class ContentPack {
  private readonly files = new Map<string, Promise<ByteSource | null>>()
  private readonly derived = new Map<string, Promise<bigint>>()

  private constructor(
    private readonly source: ByteSource,
    private readonly store: ContentStore,
    private readonly header: Records,
    readonly count: number,
    private readonly high: BigUint64Array,
    private readonly low: BigUint64Array,
    private readonly ids: BigInt64Array,
    private readonly offsets: Float64Array,
    private readonly lengths: Float64Array,
    private readonly kinds: Uint8Array,
    private readonly paths: Int32Array,
    private readonly blobFiles: Uint32Array,
    private readonly pathHashes: BigUint64Array,
    private readonly pathEntries: Int32Array
  ) {}

  static async open(source: ByteSource, store: ContentStore, onProgress?: (done: number, total: number) => void): Promise<ContentPack> {
    const header = new Records(await source.read(0, HEADER_SIZE))
    if (header.bytes.length < HEADER_SIZE || header.u32(0) !== MAGIC) {
      throw new Error('This client.fpack isn’t a content pack')
    }
    if (header.u16(4) !== VERSION) {
      throw new Error(`This Ferrite client stores its content in version ${header.u16(4)}, and only version ${VERSION} can be read here`)
    }
    const { offset, count } = header.section(32)
    const high = new BigUint64Array(count)
    const low = new BigUint64Array(count)
    const ids = new BigInt64Array(count)
    const offsets = new Float64Array(count)
    const lengths = new Float64Array(count)
    const kinds = new Uint8Array(count)
    const paths = new Int32Array(count)
    const blobFiles = new Uint32Array(count)
    for (let first = 0; first < count; first += ENTRIES_PER_READ) {
      const size = Math.min(ENTRIES_PER_READ, count - first)
      const r = new Records(await source.read(offset + first * ENTRY_SIZE, size * ENTRY_SIZE))
      for (let i = 0, at = 0; i < size; i++, at += ENTRY_SIZE) {
        const entry = first + i
        high[entry] = r.u64(at)
        low[entry] = r.u64(at + 8)
        ids[entry] = r.i64(at + 16)
        offsets[entry] = Number(r.i64(at + 88))
        lengths[entry] = Number(r.i64(at + 96))
        kinds[entry] = r.u16(at + 106) & TOMBSTONE ? 0 : r.u16(at + 104)
        paths[entry] = r.i32(at + 108)
        blobFiles[entry] = r.u32(at + 112)
      }
      onProgress?.(first + size, count)
    }
    const index = header.section(48)
    const r = new Records(await source.read(index.offset, index.count * 16))
    const pathHashes = new BigUint64Array(index.count)
    const pathEntries = new Int32Array(index.count)
    for (let i = 0; i < index.count; i++) {
      pathHashes[i] = r.u64(i * 16)
      pathEntries[i] = r.i32(i * 16 + 8)
    }
    return new ContentPack(source, store, header, count, high, low, ids, offsets, lengths, kinds, paths, blobFiles, pathHashes, pathEntries)
  }

  kindOf(entry: number): number {
    return this.kinds[entry]
  }

  guidOf(entry: number) {
    return this.high[entry].toString(16).padStart(16, '0') + this.low[entry].toString(16).padStart(16, '0')
  }

  idOf(entry: number) {
    return this.ids[entry]
  }

  sizeOf(entry: number) {
    return this.lengths[entry]
  }

  get size() {
    return this.source.size
  }

  countOf(kind: Kind) {
    return this.kinds.reduce((sum, x) => sum + (x === kind ? 1 : 0), 0)
  }

  /** Every entry of a GUID: a model file has one for each mesh, clip and so on. */
  entriesOf(guid: string): number[] {
    if (!/^[0-9a-f]{32}$/i.test(guid)) {
      return []
    }
    const high = BigInt(`0x${guid.slice(0, 16)}`)
    const low = BigInt(`0x${guid.slice(16)}`)
    let from = 0
    let to = this.count
    while (from < to) {
      const middle = (from + to) >> 1
      if (this.high[middle] < high || (this.high[middle] === high && this.low[middle] < low)) from = middle + 1
      else to = middle
    }
    const out: number[] = []
    for (let i = from; i < this.count && this.high[i] === high && this.low[i] === low; i++) {
      out.push(i)
    }
    return out
  }

  find(guid: string, id: bigint, kind: Kind): number {
    return this.entriesOf(guid).find((x) => this.ids[x] === id && this.kinds[x] === kind) ?? -1
  }

  /**
   * What the cook made out of a Unity object is listed under a hash of that object's id: "frms" for the
   * mesh to draw, "fmtl" for a material, "fgtx" for a texture.
   */
  async findDerived(guid: string, id: bigint, kind: Kind, tag: string): Promise<number> {
    const key = tag + id
    let pending = this.derived.get(key)
    if (!pending) {
      pending = (async () => {
        const input = new Records(new Uint8Array(12))
        input.bytes.set(new TextEncoder().encode(tag))
        input.view.setBigInt64(4, id, true)
        const hash = new Records(new Uint8Array(await crypto.subtle.digest('SHA-256', input.bytes as Uint8Array<ArrayBuffer>)))
        return hash.i64(0) & 0x7fffffffffffffffn || 1n
      })()
      this.derived.set(key, pending)
    }
    return this.find(guid, await pending, kind)
  }

  /** The entry of an asset path, -1 when the client doesn't have it. */
  findPath(path: string): number {
    // FNV-1a over the upper-case UTF-16 text.
    let hash = 14695981039346656037n
    for (let i = 0; i < path.length; i++) {
      const code = path[i].toUpperCase().charCodeAt(0)
      hash = BigInt.asUintN(64, (hash ^ BigInt(code & 0xff)) * 1099511628211n)
      hash = BigInt.asUintN(64, (hash ^ BigInt(code >> 8)) * 1099511628211n)
    }
    let from = 0
    let to = this.pathHashes.length
    while (from < to) {
      const middle = (from + to) >> 1
      if (this.pathHashes[middle] < hash) from = middle + 1
      else to = middle
    }
    return this.pathHashes[from] === hash ? this.pathEntries[from] : -1
  }

  async pathOf(entry: number): Promise<string> {
    const index = this.paths[entry]
    if (index < 0) {
      return ''
    }
    const range = new Records(await this.source.read(this.header.section(64).offset + index * 4, 8))
    return new TextDecoder().decode(await this.source.read(this.header.section(80).offset + range.i32(0), range.i32(4) - range.i32(0)))
  }

  private async pathTable() {
    const offsets = this.header.section(64)
    const data = this.header.section(80)
    const table = new Records(await this.source.read(offsets.offset, offsets.count * 4))
    const text = new Records(await this.source.read(data.offset, data.count))
    return { table, text }
  }

  /** Every entry that has a path, with that path in lower case. */
  async listPaths(visit: (entry: number, path: string) => void) {
    const { table, text } = await this.pathTable()
    const known = new Map<number, string>()
    for (let i = 0; i < this.count; i++) {
      const index = this.paths[i]
      if (index < 0 || this.kinds[i] === 0) {
        continue
      }
      let path = known.get(index)
      if (path === undefined) {
        path = text.text(table.i32(index * 4), table.i32(index * 4 + 4)).toLowerCase()
        known.set(index, path)
      }
      visit(i, path)
    }
  }

  /** The entries of a kind whose lower-case path ends like this. Reads every path there is. */
  async withSuffix(kind: Kind, suffix: string): Promise<number[]> {
    const { table, text } = await this.pathTable()
    const out: number[] = []
    for (let i = 0; i < this.count; i++) {
      if (this.kinds[i] === kind && this.paths[i] >= 0) {
        const end = table.i32(this.paths[i] * 4 + 4)
        const start = Math.max(table.i32(this.paths[i] * 4), end - suffix.length)
        if (text.text(start, end).toLowerCase() === suffix) {
          out.push(i)
        }
      }
    }
    return out
  }

  /** The content of an entry, or a part of it. */
  async read(entry: number, offset = 0, length = this.lengths[entry] - offset): Promise<Uint8Array> {
    const file = this.blobFiles[entry]
    const kind = KIND_FOLDERS[this.kinds[entry]]
    length = Math.min(length, this.lengths[entry] - offset)
    let source: ByteSource | null
    let start = this.offsets[entry]
    if (file === IN_PACK) {
      source = this.source
    } else if (file < FIRST_NON_BUCKET) {
      source = await this.file(`store/${kind}/${String(file).padStart(4, '0')}.fblk`)
    } else if (file === OWN_FILE) {
      const hash = await this.source.read(this.header.section(32).offset + entry * ENTRY_SIZE + 24, 32)
      const name = Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('')
      source = await this.file(`store/blobs/${name.slice(0, 2)}/${name}`)
      start = 0
    } else {
      source = null
    }
    const bytes = source && (await source.read(start + offset, length))
    if (!bytes || bytes.length < length) {
      throw new Error('A file of the Ferrite client is missing or cut short')
    }
    return bytes
  }

  private file(path: string) {
    let pending = this.files.get(path)
    if (!pending) {
      if (this.files.size >= MAX_OPEN) {
        this.files.delete(this.files.keys().next().value!)
      }
      pending = this.store(path)
      this.files.set(path, pending)
    }
    return pending
  }
}
