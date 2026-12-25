import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from '../asset-source'
import { type Catalog, emptyCatalog, isInterfacePath, isSkinPath, type Sound, sortCatalog } from '../catalog'
import { type FontData, isTextMeshFont, readTextMeshFont } from '../font'
import { AssetLibrary, type FoundTexture, type LibraryInfo, pictureOf } from '../library'
import { type AssetKey, assetKey } from '../unity/asset-database'
import { builtinMesh } from '../unity/builtin-meshes'
import { shapeCable } from '../unity/cable-mesh'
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
import { decodeSound } from './sound'
import { ContentPack, type ContentStore, Kind } from './pack'
import { decodeTexture } from './texture'

const CLASS_MATERIAL = 21
const CLASS_TEXTURE = 28
const CLASS_MESH = 43
const CLASS_ANIMATIONCLIP = 74
const CLASS_AUDIOCLIP = 83
const CLASS_MONOBEHAVIOUR = 114
const CLASS_OTHER = 0
const MATERIAL_ID = 2100000n
/** The ids Unity gives a file's texture: a plain one, and an array of them. */
const TEXTURE_IDS = [2800000n, 18700000n]
const PLAYED: [Kind, number][] = [
  [Kind.Clip, CLASS_ANIMATIONCLIP],
  [Kind.Sound, CLASS_AUDIOCLIP],
]
/** The GUID of the script TMP_FontAsset, which is the same in every project. */
const TEXTMESH_FONT = '71c1514a6bd24e1e882cebbe1904ce04'
/** No icon is larger. */
const ICON_SIZE = 512
const ITEM_SUFFIX = '.item.prefab'
const SKINNABLE_SUFFIX = '.skinnable.asset'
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
    for (const [kind, classID] of PLAYED) {
      if (entries.some((x) => this.pack.kindOf(x) === kind && this.pack.idOf(x) === id)) {
        return named(classID)
      }
    }
    const file = await this.file(guid)
    if (!file) {
      return named(CLASS_OTHER)
    }
    const info = id === 0n ? file.mainObject : file.getObject(id)
    return info ? { file, info } : null
  }

  async nameOf({ file, info }: ResolvedAsset): Promise<string> {
    // The file of a drawn thing is named after its GUID.
    const entry = this.pack.entriesOf(file.name).find((x) => this.pack.idOf(x) === info.pathID)
    return entry === undefined ? '' : this.pack.pathOf(entry)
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
  /** What the pack's own list of paths leaves out: pictures, materials and sounds. */
  private drawn: Promise<Map<string, number>> | null = null
  /** The clips of every file that has any. */
  private animated: Promise<Map<string, number[]>> | null = null
  /** The texture of each item's icon, by short name. */
  private icons: Promise<Map<string, AssetKey>> | null = null

  private constructor(private readonly pack: ContentPack) {
    super()
    this.db = new FerriteSource(pack)
    this.info = { bundles: 1, unreadable: 0, nodes: pack.count, totalBytes: pack.size, unityRevision: '', hasManifest: true, prefabCount: pack.countOf(Kind.Prefab), hasEntities: true }
  }

  static async open(source: ByteSource, store: ContentStore, onProgress?: (done: number, total: number) => void): Promise<FerriteLibrary> {
    return new FerriteLibrary(await ContentPack.open(source, store, onProgress))
  }

  private async fileAt(path: string): Promise<CookedFile | null> {
    const entry = this.pack.findPath(path)
    return entry >= 0 ? this.db.file(this.pack.guidOf(entry)) : null
  }

  async prefabRoot(path: string) {
    const file = path.toLowerCase().endsWith('.prefab') ? await this.fileAt(path) : await this.modelAt(path)
    const root = file?.rootTransform
    return file && root ? { file, root } : null
  }

  private async modelAt(path: string): Promise<CookedFile | null> {
    const found = this.pack.findPath(path)
    const guid = found >= 0 ? this.pack.guidOf(found) : ''
    const entry = this.pack.entriesOf(guid).find((x) => this.pack.kindOf(x) === Kind.Model)
    return entry === undefined ? null : new CookedFile(guid, await this.pack.read(entry))
  }

  async catalog(): Promise<Catalog> {
    const catalog = emptyCatalog(false)
    const { paths } = catalog
    const others = new Set<string>()
    const known = new Set<string>()
    const animated = new Set<string>()
    const assets = new Map<string, number>()
    const add = (list: string[], path: string) => {
      list.push(path)
      known.add(path)
    }
    await this.pack.listPaths((entry, path) => {
      switch (this.pack.kindOf(entry)) {
        case Kind.Prefab:
          return add(paths.prefab, path)
        case Kind.Model:
          return add(paths.model, path)
        case Kind.RenderMaterial:
          return add(paths.material, path)
        case Kind.Sound:
          return add(paths.sound, path)
        case Kind.GpuTexture:
          if (isInterfacePath(path)) paths.sprite.push(path)
          return add(isSkinPath(path) ? paths.skin : paths.texture, path)
        case Kind.Clip:
          animated.add(path)
          known.add(path)
          return
        case Kind.Data:
          if (path.endsWith('.asset')) assets.set(path, entry)
          others.add(path)
          return
        case Kind.Scene:
        case Kind.Text:
        case Kind.Video:
          others.add(path)
      }
    })
    paths.animation = [...animated]
    // A font is an asset with a picture of its letters.
    const drawn = paths.texture.filter((x) => assets.has(x))
    const fonts = await Promise.all(drawn.map((x) => this.textMeshFont(assets.get(x)!)))
    paths.font = drawn.filter((_, i) => fonts[i])
    paths.other = [...others].filter((x) => !known.has(x))
    return sortCatalog(catalog)
  }

  private async drawnAt(path: string, kind: Kind): Promise<number> {
    this.drawn ??= (async () => {
      const out = new Map<string, number>()
      await this.pack.listPaths((entry, path) => {
        const kind = this.pack.kindOf(entry)
        if (kind === Kind.GpuTexture || kind === Kind.RenderMaterial || kind === Kind.Sound) {
          out.set(`${kind}|${path}`, entry)
        }
      })
      return out
    })()
    return (await this.drawn).get(`${kind}|${path.toLowerCase()}`) ?? -1
  }

  protected async findTexture(path: string, maxSize: number): Promise<FoundTexture | null> {
    const entry = await this.drawnAt(path, Kind.GpuTexture)
    const texture = entry >= 0 ? await decodeTexture((offset, length) => this.pack.read(entry, offset, length), maxSize) : null
    return texture && { texture, border: null }
  }

  async materialKey(path: string): Promise<AssetKey | null> {
    const entry = await this.drawnAt(path, Kind.RenderMaterial)
    return entry >= 0 ? assetKey({ name: this.pack.guidOf(entry) }, MATERIAL_ID) : null
  }

  async sound(path: string): Promise<Sound | null> {
    const entry = await this.drawnAt(path, Kind.Sound)
    return entry >= 0 ? decodeSound(await this.pack.read(entry)) : null
  }

  /** The fields of a TextMesh Pro font in this asset. */
  private async textMeshFont(entry: number): Promise<any> {
    const file = new CookedFile(this.pack.guidOf(entry), await this.pack.read(entry))
    for (const info of file.objectsOfClass(CLASS_MONOBEHAVIOUR)) {
      if (file.scriptOf(info) === TEXTMESH_FONT) {
        const data = await file.read(info)
        return isTextMeshFont(data) ? data : null
      }
    }
    return null
  }

  async font(path: string): Promise<FontData | null> {
    const picture = await this.drawnAt(path, Kind.GpuTexture)
    const entry = picture < 0 ? undefined : this.pack.entriesOf(this.pack.guidOf(picture)).find((x) => this.pack.kindOf(x) === Kind.Data)
    const data = entry === undefined ? null : await this.textMeshFont(entry)
    return data && readTextMeshFont(data)
  }

  async soundOf(key: AssetKey): Promise<Sound | null> {
    const { guid } = splitKey(key)
    const entry = this.pack.entriesOf(guid).find((x) => this.pack.kindOf(x) === Kind.Sound)
    return entry === undefined ? null : decodeSound(await this.pack.read(entry))
  }

  protected async clipsIn(path: string) {
    this.animated ??= (async () => {
      const out = new Map<string, number[]>()
      await this.pack.listPaths((entry, path) => {
        if (this.pack.kindOf(entry) === Kind.Clip) {
          out.set(path, [...(out.get(path) ?? []), entry])
        }
      })
      return out
    })()
    const entries = (await this.animated).get(path) ?? []
    return Promise.all(entries.map(async (x) => ({ name: decodeClip(await this.pack.read(x)).name, key: assetKey({ name: this.pack.guidOf(x) }, this.pack.idOf(x)) })))
  }

  private async readClip(key: AssetKey) {
    const { guid, id } = splitKey(key)
    const entry = this.pack.find(guid, id, Kind.Clip)
    return entry >= 0 ? decodeClip(await this.pack.read(entry)) : null
  }

  protected async clipName(key: AssetKey): Promise<string> {
    return (await this.readClip(key))?.name ?? ''
  }

  async clip(key: AssetKey): Promise<ClipData | null> {
    return (await this.readClip(key))?.clip ?? null
  }

  protected levelFile(name: string) {
    return this.fileAt(`${LEVEL_FOLDER}${name}.unity`)
  }

  protected async prefabOfGuid(guid: string): Promise<string | undefined> {
    const entry = this.pack.entriesOf(guid).find((x) => this.pack.kindOf(x) === Kind.Prefab)
    return entry === undefined ? undefined : (await this.pack.pathOf(entry)).toLowerCase()
  }

  protected prefabNamed(guid: string) {
    return this.prefabOfGuid(guid)
  }

  protected async pictureOfGuid(guid: string): Promise<TextureData | null> {
    const entry = this.pack.entriesOf(guid).find((x) => this.pack.kindOf(x) === Kind.GpuTexture)
    return entry === undefined ? null : decodeTexture((offset, length) => this.pack.read(entry, offset, length), 8192)
  }

  protected async proceduralFiles() {
    return { scene: await this.fileAt(PROCEDURAL_SCENE), foliage: await this.fileAt(FOLIAGE_PREFAB) }
  }

  protected async plainMesh(key: AssetKey): Promise<MeshData | null> {
    const builtin = builtinMesh(key)
    if (builtin) {
      return builtin
    }
    const { guid, id } = splitKey(key)
    const drawn = await this.pack.findDerived(guid, id, Kind.RenderMesh, 'frms')
    if (drawn >= 0) {
      return shapeCable(decodeRenderMesh(await this.pack.read(drawn)))
    }
    const plain = this.pack.find(guid, id, Kind.Mesh)
    return plain >= 0 ? shapeCable(decodePlainMesh(await this.pack.read(plain))) : null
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

  override async itemIcon(shortName: string) {
    this.icons ??= this.readIcons()
    this.icons.catch(() => (this.icons = null))
    const key = (await this.icons).get(shortName)
    const texture = key ? await this.texture(key, ICON_SIZE) : null
    return pictureOf(texture && { texture, border: null })
  }

  private async readIcons() {
    const out = new Map<string, AssetKey>()
    const read = async (key: AssetKey) => {
      const item = await this.db.resolveKey(key)
      for (const { component } of item ? ((await item.file.read(item.info)).m_Component ?? []) : []) {
        const script = await this.db.resolve(item!.file, component)
        if (script?.info.classID !== CLASS_MONOBEHAVIOUR || (await this.db.scriptName(script.file, script.info)) !== 'ItemDefinition') {
          continue
        }
        const { shortname, iconSprite } = await script.file.read(script.info)
        const sprite = await this.db.resolve(script.file, iconSprite)
        if (sprite) out.set(shortname, assetKey(sprite.file, sprite.info.pathID))
      }
    }
    // One that can't be read is just missing.
    await Promise.all((await this.itemAssets()).map((x) => read(x).catch(() => {})))
    return out
  }

  protected async skinnableAssets(): Promise<AssetKey[]> {
    const lists = await this.pack.withSuffix(Kind.Data, SKINNABLE_SUFFIX)
    return lists.map((x) => assetKey({ name: this.pack.guidOf(x) }, 0n))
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
