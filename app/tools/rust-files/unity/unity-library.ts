import type { AssetObject } from '../asset-source'
import { type AssetKey, AssetDatabase, assetKey, type ResolvedObject } from './asset-database'
import { DOOR_EFFECTS } from './door-effects'
import { type ClipData, decodeClip } from './clip'
import { decodeMaterial, type MaterialData } from './material'
import { builtinMesh } from './builtin-meshes'
import { shapeCable } from './cable-mesh'
import { decodeMesh, type MeshData } from './mesh'
import { sceneRoots } from './scene-extract'
import type { SerializedFile } from './serialized-file'
import type { ByteSource } from './source'
import { cutTexture, decodeTexture, type TextureData } from './texture'
import { type Catalog, emptyCatalog, isSkinPath, type Sound, sortCatalog } from '../catalog'
import { type FontData, isTextMeshFont, readFont, readTextMeshFont } from '../font'
import { AssetLibrary, type FoundTexture, type LibraryInfo } from '../library'
import { filesOf, readSkinList, type Skin } from '../skin'
import { decodeBank } from '../sound/fsb'
import { vorbisSetups } from '../sound/vorbis-setups'

const CLASS_GAMEOBJECT = 1
const CLASS_MATERIAL = 21
const CLASS_TEXTURE = 28
const CLASS_TEXTASSET = 49
const CLASS_ANIMATIONCLIP = 74
const CLASS_AUDIOCLIP = 83
const CLASS_MONOBEHAVIOUR = 114
const CLASS_FONT = 128
const CLASS_ASSETBUNDLE = 142
const CLASS_SPRITE = 213
const CONTENT = 'shared/content.bundle'
const ITEMS = 'shared/items.preload.bundle'
const SOUNDS = 'shared/audio.bundle'
const SKINNABLES = 'shared/skinnables.preload.bundle'
const FONT_FILE = /\.(ttf|otf)$/
const PROCEDURAL_SCENE = 'BuildPlayer-Procedural Map'

/** The Bundles folder of the Unity client. */
export class UnityLibrary extends AssetLibrary {
  private manifest = new Map<string, string>()
  /** File name → source prefab paths under assets/content (entity visuals live there). */
  private readonly sourceByName = new Map<string, string[]>()
  private readonly roots = new Map<string, Promise<Map<string, AssetObject> | null>>()
  private readonly containers = new Map<string, Promise<Map<string, AssetKey[]>>>()
  private index: Promise<Map<string, AssetKey[]>> | null = null
  private guidPaths: Promise<Map<string, string>> | null = null

  private constructor(readonly db: AssetDatabase) {
    super()
  }

  static async open(sources: ByteSource[], onProgress?: (done: number, total: number) => void): Promise<UnityLibrary> {
    const library = new UnityLibrary(await AssetDatabase.open(sources, onProgress))
    const manifestText = await library.db.readText('AssetSceneManifest.json')
    if (manifestText) {
      const manifest = JSON.parse(manifestText) as { Scenes?: { Name: string; IncludedAssets: string[] }[] }
      for (const scene of manifest.Scenes ?? []) {
        for (const asset of scene.IncludedAssets ?? []) {
          const lower = asset.toLowerCase()
          library.manifest.set(lower, scene.Name)
          if (lower.startsWith('assets/content/')) {
            const name = lower.slice(lower.lastIndexOf('/') + 1)
            const list = library.sourceByName.get(name)
            if (list) {
              list.push(lower)
            } else {
              library.sourceByName.set(name, [lower])
            }
          }
        }
      }
    }
    return library
  }

  get info(): LibraryInfo {
    return { ...this.db.stats, hasManifest: this.manifest.size > 0, prefabCount: [...this.manifest.keys()].filter((x) => x.endsWith('.prefab')).length, hasEntities: false }
  }

  private sceneRootsOf(sceneNode: string): Promise<Map<string, AssetObject> | null> {
    let pending = this.roots.get(sceneNode)
    if (!pending) {
      pending = (async () => {
        const file = await this.db.getFile(sceneNode)
        if (!file) {
          return null
        }
        const roots = await sceneRoots(file)
        const lower = new Map<string, AssetObject>()
        for (const [name, info] of roots) {
          lower.set(name.toLowerCase(), info)
        }
        return lower
      })()
      this.roots.set(sceneNode, pending)
    }
    return pending
  }

  /** Rust's GameManifest GUID → prefab path table, for GameObjectRef fields. */
  private guidMap(): Promise<Map<string, string>> {
    this.guidPaths ??= (async () => {
      const out = new Map<string, string>()
      const key = await this.containerAsset(CONTENT, 'assets/manifest.asset')
      const resolved = key ? await this.db.resolveKey(key) : null
      if (resolved) {
        const manifest = await resolved.file.read(resolved.info)
        for (const entry of manifest.guidPaths ?? []) {
          out.set(entry.guid, String(entry.name).toLowerCase())
        }
      }
      return out
    })().catch(() => new Map())
    return this.guidPaths
  }

  protected async prefabOfGuid(guid: string, from: string): Promise<string | undefined> {
    return (await this.guidMap()).get(guid) ?? DOOR_EFFECTS.get(guid) ?? this.sourcePrefabFor(from)
  }

  private names: Promise<{ byGuid: Map<string, string>; byHash: Map<number, string> }> | null = null

  /** The game's own list of all its prefabs. Many of them have no looks, so nothing is drawn by it. */
  prefabNames() {
    this.names ??= (async () => {
      const key = await this.containerAsset(CONTENT, 'assets/manifest.asset')
      const resolved = key ? await this.db.resolveKey(key) : null
      const byGuid = new Map<string, string>()
      const byHash = new Map<number, string>()
      for (const { name, guid, hash } of resolved ? ((await resolved.file.read(resolved.info)).prefabProperties ?? []) : []) {
        const path = String(name).toLowerCase()
        byGuid.set(guid, path)
        byHash.set(Number(hash), path)
      }
      return { byGuid, byHash }
    })().catch(() => ({ byGuid: new Map(), byHash: new Map() }))
    return this.names
  }

  protected async prefabNamed(guid: string) {
    return (await this.prefabNames()).byGuid.get(guid)
  }

  protected async pictureOfGuid(guid: string): Promise<TextureData | null> {
    const path = (await this.guidMap()).get(guid)
    const key = path && (await this.objectAt((await this.paths()).get(path), CLASS_TEXTURE))
    return key ? decodeTexture(await key.file.read(key.info), this.db, 8192) : null
  }

  /**
   * The client's GameManifest only lists some GUIDs; entity prefabs (".../v3_temp_forest/american_beech_a.prefab")
   * share their file name with the visual prefab under assets/content, which is the fallback.
   */
  private sourcePrefabFor(lower: string): string | undefined {
    const name = lower.slice(lower.lastIndexOf('/') + 1)
    return this.sourceByName.get(name)?.[0] ?? this.sourceByName.get(name.replace(/_entity\.prefab$/, '.prefab'))?.[0]
  }

  /** The root Transform of a prefab and the scene file it is stored in. */
  async prefabRoot(path: string): Promise<{ file: SerializedFile; root: AssetObject } | null> {
    const lower = path.toLowerCase()
    const scene = this.manifest.get(lower)
    if (!scene) {
      return lower.endsWith('.prefab') && !lower.endsWith('.item.prefab') ? null : this.rootInContainer(lower)
    }
    const sceneNode = `BuildPlayer-${scene}`
    const root = (await this.sceneRootsOf(sceneNode))?.get(lower)
    const file = root && (await this.db.getFile(sceneNode))
    return root && file ? { file, root } : null
  }

  /** Models and items aren't in the asset scenes. */
  private async rootInContainer(lower: string) {
    const found = await this.objectAt((await this.container(lower.endsWith('.prefab') ? ITEMS : CONTENT)).get(lower), CLASS_GAMEOBJECT)
    const first = found && (await found.file.read(found.info)).m_Component?.[0]?.component
    const transform = found && (await this.db.resolve(found.file, first))
    return transform ? { file: transform.file, root: transform.info } : null
  }

  /** The first object of a class among those a path leads to. */
  private async objectAt(keys: AssetKey[] | undefined, classID: number): Promise<ResolvedObject | null> {
    for (const key of keys ?? []) {
      const found = await this.db.resolveKey(key)
      if (found?.info.classID === classID) {
        return found
      }
    }
    return null
  }

  /** Every path of every bundle and the objects it leads to. */
  private paths(): Promise<Map<string, AssetKey[]>> {
    this.index ??= (async () => {
      const out = new Map<string, AssetKey[]>()
      for (const bundle of this.db.bundles) {
        for (const [path, keys] of await this.container(bundle.source.name)) {
          const known = out.get(path)
          out.set(path, known ? [...known, ...keys] : keys)
        }
      }
      return out
    })()
    return this.index
  }

  async catalog(): Promise<Catalog> {
    const catalog = emptyCatalog(true)
    const { paths } = catalog
    const prefabs = new Set<string>()
    const models = new Set<string>()
    // Some models are among the prefabs of the scenes.
    for (const path of this.manifest.keys()) {
      ;(path.endsWith('.prefab') ? prefabs : models).add(path)
    }
    for (const [path, keys] of await this.paths()) {
      const classes = new Set<number>()
      for (const key of keys) {
        classes.add((await this.db.resolveKey(key))?.info.classID ?? 0)
      }
      if (classes.has(CLASS_ANIMATIONCLIP)) paths.animation.push(path)
      // A font file also leads to an empty picture, for the letters the game draws as it needs them.
      if (classes.has(CLASS_FONT) && FONT_FILE.test(path)) {
        paths.font.push(path)
        continue
      }
      if (path.endsWith('.prefab')) prefabs.add(path)
      else if (classes.has(CLASS_TEXTURE)) {
        if (path.endsWith('.asset') && classes.has(CLASS_MONOBEHAVIOUR) && (await this.textMeshFont(keys))) paths.font.push(path)
        // The other pictures of a skin only make sense on its model.
        if (isSkinPath(path)) {
          if (classes.has(CLASS_SPRITE)) paths.skin.push(path)
          continue
        }
        paths.texture.push(path)
        if (classes.has(CLASS_SPRITE)) paths.sprite.push(path)
      } else if (classes.has(CLASS_AUDIOCLIP)) paths.sound.push(path)
      else if (path.endsWith('.mat') && classes.has(CLASS_MATERIAL)) paths.material.push(path)
      else if (classes.has(CLASS_GAMEOBJECT)) models.add(path)
      else if (classes.has(CLASS_SPRITE)) paths.sprite.push(path)
      else if (!isSkinPath(path) && !classes.has(CLASS_ANIMATIONCLIP)) paths.other.push(path)
    }
    paths.prefab = [...prefabs]
    paths.model = [...models]
    return sortCatalog(catalog)
  }

  override async skin(id: string): Promise<Skin | null> {
    const paths = await this.paths()
    const folder = `assets/skins/${id}/`
    const text = await this.objectAt(paths.get(`${folder}manifest.txt`), CLASS_TEXTASSET)
    const list = text && readSkinList((await text.file.read(text.info)).m_Script)
    if (!list) {
      return null
    }
    const keys = new Map<string, AssetKey>()
    for (const name of filesOf(list.groups)) {
      const found = await this.objectAt(paths.get(folder + name.toLowerCase()), CLASS_TEXTURE)
      if (found) {
        keys.set(name, assetKey(found.file, found.info.pathID))
      }
    }
    return { id, ...list, files: new Map(), keys }
  }

  protected async findTexture(path: string, maxSize: number): Promise<FoundTexture | null> {
    const keys = (await this.paths()).get(path.toLowerCase())
    const sprite = await this.objectAt(keys, CLASS_SPRITE)
    const about = sprite && (await sprite.file.read(sprite.info))
    const { x, y, z, w } = about?.m_Border ?? { x: 0, y: 0, z: 0, w: 0 }
    const border: FoundTexture['border'] = x || y || z || w ? [x, y, z, w] : null
    const found = await this.objectAt(keys, CLASS_TEXTURE)
    if (found) {
      const texture = await decodeTexture(await found.file.read(found.info), this.db, maxSize)
      return texture && { texture, border }
    }
    return about ? this.atlasTexture(sprite!, about, maxSize) : null
  }

  /** A sprite that only exists as a piece of a bigger picture. */
  private async atlasTexture(sprite: ResolvedObject, about: any, maxSize: number): Promise<FoundTexture | null> {
    const atlas = await this.db.resolve(sprite.file, about.m_SpriteAtlas)
    const id = JSON.stringify(about.m_RenderDataKey.first)
    const entry = atlas && (await atlas.file.read(atlas.info)).m_RenderDataMap.find((x: any) => JSON.stringify(x.first.first) === id)?.second
    const found = entry && (await this.db.resolve(atlas!.file, entry.texture))
    const { width, height } = about.m_Rect
    // Atlases are kept smaller than what is in them. This picks the level the piece is right in.
    const source = found && (await found.file.read(found.info))
    const texture = source && (await decodeTexture(source, this.db, Math.ceil((maxSize * Math.max(source.m_Width, source.m_Height)) / Math.max(entry.textureRect.width, entry.textureRect.height))))
    if (!texture) {
      return null
    }
    const piece = cutTexture(texture, entry.textureRect)
    return piece && { texture: { ...piece, fullWidth: width, fullHeight: height }, border: null }
  }

  async materialKey(path: string): Promise<AssetKey | null> {
    const lower = path.toLowerCase()
    const found =
      (await this.objectAt((await this.container(CONTENT)).get(lower), CLASS_MATERIAL)) ?? (await this.objectAt((await this.paths()).get(lower), CLASS_MATERIAL))
    return found && assetKey(found.file, found.info.pathID)
  }

  async sound(path: string): Promise<Sound | null> {
    return this.decodeSound(await this.objectAt((await this.container(SOUNDS)).get(path.toLowerCase()), CLASS_AUDIOCLIP))
  }

  /** The fields of a TextMesh Pro font among these objects. */
  private async textMeshFont(keys: AssetKey[]): Promise<any> {
    for (const key of keys) {
      const found = await this.db.resolveKey(key)
      if (found?.info.classID === CLASS_MONOBEHAVIOUR && (await this.db.scriptName(found.file, found.info)).endsWith('TMP_FontAsset')) {
        const data = await found.file.read(found.info)
        return isTextMeshFont(data) ? data : null
      }
    }
    return null
  }

  async font(path: string): Promise<FontData | null> {
    const keys = (await this.paths()).get(path.toLowerCase()) ?? []
    const font = await this.objectAt(keys, CLASS_FONT)
    if (font) {
      return readFont(await font.file.read(font.info))
    }
    const data = await this.textMeshFont(keys)
    return data && readTextMeshFont(data)
  }

  async soundOf(key: AssetKey): Promise<Sound | null> {
    return this.decodeSound(await this.objectAt([key], CLASS_AUDIOCLIP))
  }

  private async decodeSound(found: ResolvedObject | null): Promise<Sound | null> {
    if (!found) {
      return null
    }
    const clip = await found.file.read(found.info)
    const { m_Source, m_Offset, m_Size } = clip.m_Resource
    const bytes = await this.db.readStream({ path: m_Source, offset: m_Offset, size: Number(m_Size) })
    return bytes && decodeBank(bytes, clip.m_Channels, clip.m_Frequency, vorbisSetups)
  }

  protected levelFile(name: string): Promise<SerializedFile | null> {
    return this.db.getFile(`BuildPlayer-${name}`)
  }

  protected async proceduralFiles() {
    return { scene: await this.db.getFile(PROCEDURAL_SCENE), foliage: await this.db.getFile(`${PROCEDURAL_SCENE}.sharedAssets`) }
  }

  protected async plainMesh(key: AssetKey): Promise<MeshData | null> {
    const resolved = await this.db.resolveKey(key)
    return resolved ? shapeCable(await decodeMesh(await resolved.file.read(resolved.info), this.db)) : builtinMesh(key)
  }

  async material(key: AssetKey): Promise<MaterialData | null> {
    const resolved = await this.db.resolveKey(key)
    if (!resolved) {
      return null
    }
    return decodeMaterial(await resolved.file.read(resolved.info), resolved.file, this.db, (file, pptr) => this.db.shaderName(file, pptr))
  }

  async texture(key: AssetKey, maxSize: number): Promise<TextureData | null> {
    const resolved = await this.db.resolveKey(key)
    return resolved ? decodeTexture(await resolved.file.read(resolved.info), this.db, maxSize) : null
  }

  /** "Assets/…/x.asset" → key, through the AssetBundle container of the bundle that holds it. */
  async containerAsset(bundleName: string, assetPath: string): Promise<AssetKey | null> {
    return (await this.container(bundleName)).get(assetPath.toLowerCase())?.at(-1) ?? null
  }

  async itemAssets(): Promise<AssetKey[]> {
    return [...(await this.container(ITEMS)).values()].flat()
  }

  protected async skinnableAssets(): Promise<AssetKey[]> {
    return [...(await this.container(SKINNABLES)).values()].flat()
  }

  async clips(path: string, names: string[]): Promise<Map<string, ClipData>> {
    const out = new Map<string, ClipData>()
    for (const key of (await this.container(CONTENT)).get(path) ?? []) {
      const found = await this.db.resolveKey(key)
      const name = found?.info.classID === CLASS_ANIMATIONCLIP ? (await found.file.readUntil(found.info, 'm_Name')).m_Name : ''
      const clip = found && names.includes(name) ? decodeClip(await found.file.read(found.info)) : null
      if (clip) {
        out.set(name, clip)
      }
    }
    return out
  }

  protected async clipsIn(path: string) {
    const out: { name: string; key: AssetKey }[] = []
    for (const key of (await this.paths()).get(path) ?? []) {
      if ((await this.db.resolveKey(key))?.info.classID === CLASS_ANIMATIONCLIP) {
        out.push({ name: await this.clipName(key), key })
      }
    }
    return out
  }

  protected async clipName(key: AssetKey): Promise<string> {
    const found = await this.db.resolveKey(key)
    return found ? (await found.file.readUntil(found.info, 'm_Name')).m_Name : ''
  }

  async clip(key: AssetKey): Promise<ClipData | null> {
    const found = await this.db.resolveKey(key)
    return found?.info.classID === CLASS_ANIMATIONCLIP ? decodeClip(await found.file.read(found.info)) : null
  }

  /** Every asset path of a bundle and what it leads to: a model file holds many assets. */
  container(bundleName: string): Promise<Map<string, AssetKey[]>> {
    let pending = this.containers.get(bundleName)
    if (!pending) {
      pending = this.readContainer(bundleName)
      this.containers.set(bundleName, pending)
    }
    return pending
  }

  private async readContainer(bundleName: string): Promise<Map<string, AssetKey[]>> {
    const out = new Map<string, AssetKey[]>()
    const wanted = bundleName.toLowerCase().replace(/\\/g, '/')
    const bundle = this.db.bundles.find((b) => {
      const name = b.source.name.toLowerCase()
      return name === wanted || name.endsWith('/' + wanted) || wanted.endsWith('/' + name)
    })
    if (!bundle) {
      return out
    }
    for (const node of bundle.nodes) {
      if ((node.flags & 4) === 0) {
        continue
      }
      const file = await this.db.getFile(node.path)
      if (!file) {
        continue
      }
      for (const info of file.objectsOfClass(CLASS_ASSETBUNDLE)) {
        const ab = await file.read(info)
        for (const entry of ab.m_Container ?? []) {
          const resolved = await this.db.resolve(file, entry.second?.asset)
          if (resolved) {
            const path = String(entry.first).toLowerCase()
            const key = assetKey(resolved.file, resolved.info.pathID)
            const keys = out.get(path)
            if (keys) {
              keys.push(key)
            } else {
              out.set(path, [key])
            }
          }
        }
      }
    }
    return out
  }
}
