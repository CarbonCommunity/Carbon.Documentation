import { SerializedFile, type ObjectInfo, type PPtr } from './serialized-file'
import type { ByteSource } from './source'
import { type BundleNode, UnityBundle } from './unity-fs'

export interface IndexedNode {
  bundle: UnityBundle
  node: BundleNode
}

export interface ResolvedObject {
  file: SerializedFile
  info: ObjectInfo
}

/** A stable, transferable reference to an object: "<serialized file name>:<pathID>". */
export type AssetKey = string

export function assetKey(file: { readonly name: string }, pathID: bigint): AssetKey {
  return `${file.name}:${pathID}`
}

export interface StreamingInfo {
  offset: bigint | number
  size: number
  path: string
}

export interface BundleFolderStats {
  bundles: number
  /** Bundle files that could not be opened and are left out. */
  unreadable: number
  nodes: number
  totalBytes: number
  unityRevision: string
}

/**
 * The picked Rust client "Bundles" folder: every bundle's directory, indexed by node name, so the
 * externals a serialized file references ("archive:/CAB-…/CAB-…") resolve to the bundle that holds them.
 */
export class AssetDatabase {
  private readonly nodes = new Map<string, IndexedNode>()
  private readonly files = new Map<string, Promise<SerializedFile | null>>()
  private readonly scriptNames = new Map<string, Promise<string>>()
  private readonly shaderNames = new Map<string, Promise<string>>()
  private readonly textFiles = new Map<string, ByteSource>()
  readonly bundles: UnityBundle[] = []
  private unreadable = 0

  static async open(sources: ByteSource[], onProgress?: (done: number, total: number) => void): Promise<AssetDatabase> {
    const db = new AssetDatabase()
    const bundleSources = sources.filter((s) => s.name.toLowerCase().endsWith('.bundle'))
    for (const s of sources) {
      if (!s.name.toLowerCase().endsWith('.bundle')) {
        db.textFiles.set(s.name.toLowerCase(), s)
      }
    }
    let done = 0
    await Promise.all(
      bundleSources.map(async (source) => {
        try {
          const bundle = await UnityBundle.open(source)
          db.bundles.push(bundle)
          for (const node of bundle.nodes) {
            db.nodes.set(node.path, { bundle, node })
          }
        } catch {
          db.unreadable++
        }
        onProgress?.(++done, bundleSources.length)
      })
    )
    return db
  }

  get stats(): BundleFolderStats {
    return {
      bundles: this.bundles.length,
      unreadable: this.unreadable,
      nodes: this.nodes.size,
      totalBytes: this.bundles.reduce((sum, b) => sum + b.source.size, 0),
      unityRevision: this.bundles[0]?.unityRevision ?? '',
    }
  }

  hasNode(name: string) {
    return this.nodes.has(name)
  }

  findNode(name: string): IndexedNode | undefined {
    return this.nodes.get(name)
  }

  async readText(fileName: string): Promise<string | null> {
    for (const [name, source] of this.textFiles) {
      if (name === fileName.toLowerCase() || name.endsWith('/' + fileName.toLowerCase())) {
        return new TextDecoder().decode(await source.read(0, source.size))
      }
    }
    return null
  }

  /** Opens (and caches) the serialized file stored in a bundle node. */
  getFile(nodeName: string): Promise<SerializedFile | null> {
    let pending = this.files.get(nodeName)
    if (!pending) {
      const indexed = this.nodes.get(nodeName)
      if (!indexed || (indexed.node.flags & 4) === 0) {
        pending = Promise.resolve(null)
      } else {
        const { bundle, node } = indexed
        pending = SerializedFile.open(nodeName, node.size, (offset, length) => bundle.readNode(node, offset, length)).catch(() => null)
      }
      this.files.set(nodeName, pending)
    }
    return pending
  }

  /** Resolves a PPtr's file id against the file it was read from (0 = same file). */
  async resolveFile(from: SerializedFile, fileID: number): Promise<SerializedFile | null> {
    if (fileID === 0) {
      return from
    }
    const external = from.externals[fileID - 1]
    if (!external) {
      return null
    }
    return this.getFile(externalNodeName(external))
  }

  async resolve(from: SerializedFile, pptr: PPtr | null | undefined): Promise<ResolvedObject | null> {
    if (!pptr || pptr.m_PathID === 0n) {
      return null
    }
    const file = await this.resolveFile(from, pptr.m_FileID)
    const info = file?.getObject(pptr.m_PathID)
    return file && info ? { file, info } : null
  }

  async resolveKey(key: AssetKey): Promise<ResolvedObject | null> {
    const split = key.lastIndexOf(':')
    const file = await this.getFile(key.slice(0, split))
    const info = file?.getObject(BigInt(key.slice(split + 1)))
    return file && info ? { file, info } : null
  }

  /** Reads streamed data (mesh vertices, texture pixels) out of a .resS / .resource node. */
  async readStream(stream: StreamingInfo, offset = 0, length = stream.size - offset): Promise<Uint8Array | null> {
    if (!stream.path || !stream.size) {
      return null
    }
    const indexed = this.nodes.get(externalNodeName(stream.path))
    if (!indexed) {
      return null
    }
    return indexed.bundle.readNode(indexed.node, Number(stream.offset) + offset, length)
  }

  /** A shader's name ("Rust/Standard", "Nature/Foliage"…), read without its compiled programs. */
  shaderName(file: SerializedFile, pptr: PPtr | null | undefined): Promise<string> {
    return (async () => {
      const resolved = await this.resolve(file, pptr)
      if (!resolved) {
        return ''
      }
      const key = assetKey(resolved.file, resolved.info.pathID)
      let pending = this.shaderNames.get(key)
      if (!pending) {
        pending = resolved.file
          .readUntil<{ m_Name?: string; m_ParsedForm?: { m_Name?: string } }>(resolved.info, 'm_ParsedForm')
          .then((shader) => shader.m_ParsedForm?.m_Name || shader.m_Name || '')
          .catch(() => '')
        this.shaderNames.set(key, pending)
      }
      return pending
    })()
  }

  async nameOf({ file, info }: ResolvedObject): Promise<string> {
    return (await file.read<{ m_Name?: string }>(info).catch(() => null))?.m_Name ?? ''
  }

  /** Class name of a MonoBehaviour's script ("RendererLOD", "UnityEngine.Rendering.Volume"…). */
  scriptName(file: SerializedFile, info: ObjectInfo): Promise<string> {
    const ref = file.scriptOf(info)
    if (!ref) {
      return Promise.resolve('')
    }
    const cacheKey = `${file.name}|${ref.fileIndex}|${ref.pathID}`
    let pending = this.scriptNames.get(cacheKey)
    if (!pending) {
      pending = (async () => {
        const resolved = await this.resolve(file, { m_FileID: ref.fileIndex, m_PathID: ref.pathID })
        if (!resolved) {
          return ''
        }
        const script = await resolved.file.read<{ m_ClassName: string; m_Namespace: string }>(resolved.info)
        return script.m_Namespace ? `${script.m_Namespace}.${script.m_ClassName}` : script.m_ClassName
      })().catch(() => '')
      this.scriptNames.set(cacheKey, pending)
    }
    return pending
  }
}

/** "archive:/CAB-abc/CAB-abc.resS" → "CAB-abc.resS" */
export function externalNodeName(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash >= 0 ? path.slice(slash + 1) : path
}
