import { BinaryStream } from './binary-stream'
import { lz4Decompress } from './lz4'
import type { ByteSource } from './source'

export interface BundleNode {
  path: string
  /** Offset inside the bundle's (uncompressed) data stream. */
  offset: number
  size: number
  flags: number
}

interface BundleBlock {
  uncompressedSize: number
  compressedSize: number
  flags: number
  /** Where this block's bytes start in the bundle file. */
  fileOffset: number
  /** Where this block's bytes start in the uncompressed data stream. */
  dataOffset: number
}

const COMPRESSION_NONE = 0
const COMPRESSION_LZMA = 1
const COMPRESSION_LZ4 = 2
const COMPRESSION_LZ4HC = 3

const FLAG_BLOCKS_INFO_AT_END = 0x80
const FLAG_BLOCK_INFO_NEEDS_PADDING = 0x200

/**
 * A UnityFS asset bundle. Rust ships its bundles uncompressed, so reads map straight onto file slices;
 * LZ4 chunk-compressed bundles are supported too (blocks are decompressed on demand and cached).
 */
export class UnityBundle {
  readonly source: ByteSource
  readonly unityRevision: string
  readonly nodes: BundleNode[]
  private readonly blocks: BundleBlock[]
  private readonly uncompressed: boolean
  private readonly dataStart: number
  private readonly blockCache = new Map<number, Promise<Uint8Array>>()

  private constructor(source: ByteSource, unityRevision: string, nodes: BundleNode[], blocks: BundleBlock[], dataStart: number) {
    this.source = source
    this.unityRevision = unityRevision
    this.nodes = nodes
    this.blocks = blocks
    this.dataStart = dataStart
    this.uncompressed = blocks.every((b) => (b.flags & 0x3f) === COMPRESSION_NONE)
  }

  static async open(source: ByteSource): Promise<UnityBundle> {
    const head = new BinaryStream(await source.read(0, Math.min(source.size, 4096)), false)
    const signature = head.cstring()
    if (signature !== 'UnityFS') {
      throw new Error(`${source.name}: not a UnityFS bundle (${signature})`)
    }
    const formatVersion = head.u32()
    head.cstring() // player version, e.g. "5.x.x"
    const unityRevision = head.cstring()
    const size = head.i64n()
    const compressedInfoSize = head.u32()
    const uncompressedInfoSize = head.u32()
    const flags = head.u32()
    if (formatVersion >= 7) {
      head.align(16)
    }

    const infoOffset = flags & FLAG_BLOCKS_INFO_AT_END ? size - compressedInfoSize : head.position
    const rawInfo = await source.read(infoOffset, compressedInfoSize)
    const infoCompression = flags & 0x3f
    let info: Uint8Array
    if (infoCompression === COMPRESSION_NONE) {
      info = rawInfo
    } else if (infoCompression === COMPRESSION_LZ4 || infoCompression === COMPRESSION_LZ4HC) {
      info = lz4Decompress(rawInfo, uncompressedInfoSize)
    } else {
      throw new Error(`${source.name}: unsupported block info compression ${infoCompression}`)
    }

    let dataStart = flags & FLAG_BLOCKS_INFO_AT_END ? head.position : infoOffset + compressedInfoSize
    if (flags & FLAG_BLOCK_INFO_NEEDS_PADDING) {
      dataStart = Math.ceil(dataStart / 16) * 16
    }

    const r = new BinaryStream(info, false)
    r.skip(16) // uncompressed data hash
    const blockCount = r.i32()
    const blocks: BundleBlock[] = []
    let fileOffset = dataStart
    let dataOffset = 0
    for (let i = 0; i < blockCount; i++) {
      const uncompressedSize = r.u32()
      const compressedSize = r.u32()
      const blockFlags = r.u16()
      blocks.push({ uncompressedSize, compressedSize, flags: blockFlags, fileOffset, dataOffset })
      fileOffset += compressedSize
      dataOffset += uncompressedSize
    }
    const nodeCount = r.i32()
    const nodes: BundleNode[] = []
    for (let i = 0; i < nodeCount; i++) {
      const offset = r.i64n()
      const nodeSize = r.i64n()
      const nodeFlags = r.u32()
      const path = r.cstring()
      nodes.push({ path, offset, size: nodeSize, flags: nodeFlags })
    }
    return new UnityBundle(source, unityRevision, nodes, blocks, dataStart)
  }

  /** Reads bytes from the uncompressed data stream (node offsets are relative to it). */
  async read(offset: number, length: number): Promise<Uint8Array> {
    if (length <= 0) {
      return new Uint8Array(0)
    }
    if (this.uncompressed) {
      return this.source.read(this.dataStart + offset, length)
    }

    const out = new Uint8Array(length)
    let written = 0
    let blockIndex = this.findBlock(offset)
    while (written < length && blockIndex < this.blocks.length) {
      const block = this.blocks[blockIndex]
      const start = offset + written - block.dataOffset
      const take = Math.min(block.uncompressedSize - start, length - written)
      const data = await this.readBlock(blockIndex)
      out.set(data.subarray(start, start + take), written)
      written += take
      blockIndex++
    }
    return out
  }

  readNode(node: BundleNode, offset = 0, length = node.size - offset): Promise<Uint8Array> {
    return this.read(node.offset + offset, length)
  }

  private findBlock(offset: number) {
    let lo = 0
    let hi = this.blocks.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.blocks[mid].dataOffset <= offset) {
        lo = mid
      } else {
        hi = mid - 1
      }
    }
    return lo
  }

  private readBlock(index: number): Promise<Uint8Array> {
    let pending = this.blockCache.get(index)
    if (!pending) {
      const block = this.blocks[index]
      pending = this.source.read(block.fileOffset, block.compressedSize).then((raw) => {
        const compression = block.flags & 0x3f
        if (compression === COMPRESSION_NONE) {
          return raw
        }
        if (compression === COMPRESSION_LZ4 || compression === COMPRESSION_LZ4HC) {
          return lz4Decompress(raw, block.uncompressedSize)
        }
        throw new Error(`${this.source.name}: unsupported block compression ${compression === COMPRESSION_LZMA ? 'LZMA' : compression}`)
      })
      this.blockCache.set(index, pending)
      // Keep a handful of decompressed blocks around; LZ4 blocks are ~128 KB each.
      if (this.blockCache.size > 64) {
        const oldest = this.blockCache.keys().next().value as number
        this.blockCache.delete(oldest)
      }
    }
    return pending
  }
}
