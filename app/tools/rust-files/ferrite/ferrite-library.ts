import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from '../asset-source'
import { AssetLibrary, type LibraryInfo } from '../library'
import { type AssetKey, assetKey } from '../unity/asset-database'
import type { ClipData } from '../unity/clip'
import type { MaterialData } from '../unity/material'
import type { MeshData } from '../unity/mesh'
import type { PPtr } from '../unity/serialized-file'
import type { ByteSource } from '../unity/source'
import type { TextureData } from '../unity/texture'
import { Records } from './binary'
import { decodeClip } from './clip'
import { CookedFile } from './cooked-file'
import { decodeMaterial } from './material'
import { decodePlainMesh, decodeRenderMesh } from './mesh'
import { ContentPack, type ContentStore, Kind } from './pack'
import { decodeTexture } from './texture'

const CLASS_MATERIAL = 21
const CLASS_TEXTURE = 28
const CLASS_MESH = 43
const CLASS_OTHER = 0
const MATERIAL_ID = 2100000n
/** The ids Unity gives a file's texture: a plain one, and an array of them. */
const TEXTURE_IDS = [2800000n, 18700000n]
const ITEM_SUFFIX = '.item.prefab'
const LEVEL_FOLDER = 'assets/scenes/release/'
const PROCEDURAL_SCENE = `${LEVEL_FOLDER}procedural map.unity`
const FOLIAGE_PREFAB = 'assets/prefabs/world/foliage.procmap.v3.prefab'

/** Stands in for a file whose objects are read some other way: a model, a texture, a material. */
class NamedFile implements AssetFile {
  constructor(readonly name: string) {}

  getObject(pathID: bigint): AssetObject {
    return { pathID, classID: CLASS_OTHER }
  }

  *objectsOfClass(): IterableIterator<AssetObject> {}

  read(): Promise<never> {
    return Promise.reject(new Error('This isn’t a file of objects'))
  }

  readUntil(): Promise<never> {
    return this.read()
  }
}

/** Finds objects by their Unity GUID, which is how Ferrite's content still points at things. */
class FerriteSource implements AssetSource {
  private readonly files = new Map<string, Promise<CookedFile | null>>()
  private scripts: Promise<Map<string, string>> | null = null

  constructor(private readonly pack: ContentPack) {}

  /** A prefab, scene or asset with objects in it. */
  file(guid: string): Promise<CookedFile | null> {
    let pending = this.files.get(guid)
    if (!pending) {
      const entry = this.pack.entriesOf(guid).find((x) => [Kind.Prefab, Kind.Scene, Kind.Data].includes(this.pack.kindOf(x)))
      pending = entry === undefined ? Promise.resolve(null) : this.pack.read(entry).then((bytes) => new CookedFile(guid, bytes))
      this.files.set(guid, pending)
    }
    return pending
  }

  async resolve(from: AssetFile, pptr: PPtr | null | undefined): Promise<ResolvedAsset | null> {
    if (!pptr || pptr.m_PathID === 0n) {
      return null
    }
    if (pptr.m_FileID === 0) {
      const info = from.getObject(pptr.m_PathID)
      return info ? { file: from, info } : null
    }
    return from instanceof CookedFile ? this.find(from.guidOf(pptr.m_FileID), pptr.m_PathID) : null
  }

  resolveKey(key: AssetKey): Promise<ResolvedAsset | null> {
    const { guid, id } = splitKey(key)
    return this.find(guid, id)
  }

  private async find(guid: string, id: bigint): Promise<ResolvedAsset | null> {
    const entries = this.pack.entriesOf(guid)
    if (entries.length === 0) {
      return null
    }
    const named = (classID: number) => ({ file: new NamedFile(guid), info: { pathID: id, classID } })
    // Drawn things are looked up by their key later on, so the file they came from needn't be opened.
    if (id === MATERIAL_ID) {
      return named(CLASS_MATERIAL)
    }
    if (TEXTURE_IDS.includes(id)) {
      return named(CLASS_TEXTURE)
    }
    if (entries.some((x) => this.pack.kindOf(x) === Kind.Mesh && this.pack.idOf(x) === id)) {
      return named(CLASS_MESH)
    }
    const file = await this.file(guid)
    if (!file) {
      return named(CLASS_OTHER)
    }
    const info = id === 0n ? file.mainObject : file.getObject(id)
    return info ? { file, info } : null
  }

  async scriptName(file: AssetFile, info: AssetObject): Promise<string> {
    const guid = file instanceof CookedFile ? file.scriptOf(info) : null
    this.scripts ??= this.readScripts()
    return guid ? ((await this.scripts).get(guid) ?? '') : ''
  }

  /** Script GUID to class name: a script's file is named after its class. */
  private async readScripts() {
    const out = new Map<string, string>()
    // The one entry with this reserved GUID.
    const entry = this.pack.entriesOf('00000000000000000000000000000002').find((x) => this.pack.kindOf(x) === Kind.ScriptIndex)
    if (entry === undefined) {
      return out
    }
    const r = new Records(await this.pack.read(entry))
    const list = r.section(24)
    const offsets = r.section(40).offset
    const data = r.section(56).offset
    for (let i = 0; i < list.count; i++) {
      const at = list.offset + i * 32
      const path = r.string(offsets, data, r.i32(at + 16))
      out.set(r.guid(at), path.slice(path.lastIndexOf('/') + 1).replace(/\.cs$/, ''))
    }
    return out
  }
}

function splitKey(key: AssetKey) {
  const split = key.lastIndexOf(':')
  return { guid: key.slice(0, split), id: BigInt(key.slice(split + 1)) }
}

/** The content folder of a Ferrite client. */
export class FerriteLibrary extends AssetLibrary {
  readonly db: FerriteSource
  readonly info: LibraryInfo

  private constructor(private readonly pack: ContentPack) {
    super()
    this.db = new FerriteSource(pack)
    this.info = { bundles: 1, unreadable: 0, nodes: pack.count, totalBytes: pack.size, unityRevision: '', hasManifest: true, prefabCount: pack.countOf(Kind.Prefab) }
  }

  static async open(source: ByteSource, store: ContentStore, onProgress?: (done: number, total: number) => void): Promise<FerriteLibrary> {
    return new FerriteLibrary(await ContentPack.open(source, store, onProgress))
  }

  private async fileAt(path: string): Promise<CookedFile | null> {
    const entry = this.pack.findPath(path)
    return entry >= 0 ? this.db.file(this.pack.guidOf(entry)) : null
  }

  async prefabRoot(path: string) {
    const file = path.toLowerCase().endsWith('.prefab') ? await this.fileAt(path) : null
    const root = file?.rootTransform
    return file && root ? { file, root } : null
  }

  protected levelFile(name: string) {
    return this.fileAt(`${LEVEL_FOLDER}${name}.unity`)
  }

  protected async prefabOfGuid(guid: string): Promise<string | undefined> {
    const entry = this.pack.entriesOf(guid).find((x) => this.pack.kindOf(x) === Kind.Prefab)
    return entry === undefined ? undefined : (await this.pack.pathOf(entry)).toLowerCase()
  }

  protected async proceduralFiles() {
    return { scene: await this.fileAt(PROCEDURAL_SCENE), foliage: await this.fileAt(FOLIAGE_PREFAB) }
  }

  async mesh(key: AssetKey): Promise<MeshData | null> {
    const { guid, id } = splitKey(key)
    const drawn = await this.pack.findDerived(guid, id, Kind.RenderMesh, 'frms')
    if (drawn >= 0) {
      return decodeRenderMesh(await this.pack.read(drawn))
    }
    const plain = this.pack.find(guid, id, Kind.Mesh)
    return plain >= 0 ? decodePlainMesh(await this.pack.read(plain)) : null
  }

  async material(key: AssetKey): Promise<MaterialData | null> {
    const { guid, id } = splitKey(key)
    const entry = await this.pack.findDerived(guid, id, Kind.RenderMaterial, 'fmtl')
    return entry >= 0 ? decodeMaterial(await this.pack.read(entry)) : null
  }

  async texture(key: AssetKey, maxSize: number): Promise<TextureData | null> {
    const { guid, id } = splitKey(key)
    // Materials point straight at what the cook made, anything else at Unity's texture.
    let entry = this.pack.find(guid, id, Kind.GpuTexture)
    for (const other of [id, ...TEXTURE_IDS]) {
      entry = entry >= 0 ? entry : await this.pack.findDerived(guid, other, Kind.GpuTexture, 'fgtx')
    }
    return entry >= 0 ? decodeTexture((offset, length) => this.pack.read(entry, offset, length), maxSize) : null
  }

  async containerAsset(_bundle: string, assetPath: string): Promise<AssetKey | null> {
    const entry = this.pack.findPath(assetPath)
    return entry >= 0 ? assetKey({ name: this.pack.guidOf(entry) }, 0n) : null
  }

  async itemAssets(): Promise<AssetKey[]> {
    const items = await this.pack.withSuffix(Kind.Prefab, ITEM_SUFFIX)
    return items.map((x) => assetKey({ name: this.pack.guidOf(x) }, 0n))
  }

  async clips(path: string, names: string[]): Promise<Map<string, ClipData>> {
    const out = new Map<string, ClipData>()
    const file = this.pack.findPath(path)
    for (const entry of file >= 0 ? this.pack.entriesOf(this.pack.guidOf(file)) : []) {
      if (this.pack.kindOf(entry) === Kind.Clip) {
        const { name, clip } = decodeClip(await this.pack.read(entry))
        if (names.includes(name)) {
          out.set(name, clip)
        }
      }
    }
    return out
  }
}
