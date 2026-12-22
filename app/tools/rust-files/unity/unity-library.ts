import type { AssetObject } from '../asset-source'
import { type AssetKey, AssetDatabase, assetKey } from './asset-database'
import { type ClipData, decodeClip } from './clip'
import { decodeMaterial, type MaterialData } from './material'
import { decodeMesh, type MeshData } from './mesh'
import { sceneRoots } from './scene-extract'
import type { SerializedFile } from './serialized-file'
import type { ByteSource } from './source'
import { decodeTexture, type TextureData } from './texture'
import { AssetLibrary, type LibraryInfo } from '../library'

const CLASS_ANIMATIONCLIP = 74
const CLASS_ASSETBUNDLE = 142
const CONTENT = 'shared/content.bundle'
const ITEMS = 'shared/items.preload.bundle'
const PROCEDURAL_SCENE = 'BuildPlayer-Procedural Map'

/** The Bundles folder of the Unity client. */
export class UnityLibrary extends AssetLibrary {
  private manifest = new Map<string, string>()
  /** File name → source prefab paths under assets/content (entity visuals live there). */
  private readonly sourceByName = new Map<string, string[]>()
  private readonly roots = new Map<string, Promise<Map<string, AssetObject> | null>>()
  private readonly containers = new Map<string, Promise<Map<string, AssetKey[]>>>()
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
    return { ...this.db.stats, hasManifest: this.manifest.size > 0, prefabCount: this.manifest.size }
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
    return (await this.guidMap()).get(guid) ?? this.sourcePrefabFor(from)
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
      return null
    }
    const sceneNode = `BuildPlayer-${scene}`
    const root = (await this.sceneRootsOf(sceneNode))?.get(lower)
    const file = root && (await this.db.getFile(sceneNode))
    return root && file ? { file, root } : null
  }

  protected levelFile(name: string): Promise<SerializedFile | null> {
    return this.db.getFile(`BuildPlayer-${name}`)
  }

  protected async proceduralFiles() {
    return { scene: await this.db.getFile(PROCEDURAL_SCENE), foliage: await this.db.getFile(`${PROCEDURAL_SCENE}.sharedAssets`) }
  }

  async mesh(key: AssetKey): Promise<MeshData | null> {
    const resolved = await this.db.resolveKey(key)
    return resolved ? decodeMesh(await resolved.file.read(resolved.info), this.db) : null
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
