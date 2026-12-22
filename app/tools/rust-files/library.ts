import { AssetDatabase, type AssetKey, assetKey } from './unity/asset-database'
import { decodeMaterial, type MaterialData } from './unity/material'
import { decodeMesh, type MeshData } from './unity/mesh'
import type { ObjectInfo, SerializedFile } from './unity/serialized-file'
import { extractHierarchy, sceneRoots, type TemplateData } from './unity/scene-extract'
import type { ByteSource } from './unity/source'
import { decodeTexture, type TextureData } from './unity/texture'

const CLASS_ASSETBUNDLE = 142

/** Level scene roots that the viewer draws itself (terrain, water, sky) or that hold no visuals. */
const LEVEL_SKIP_ROOTS = new Set(['Main Camera', 'Sky Dome', 'Ocean', 'Water System', 'Terrain', 'Spawn Points', 'Game Setup', 'World Setup', 'Water Bodies'])

export interface LibraryInfo {
  bundles: number
  unreadable: number
  nodes: number
  totalBytes: number
  unityRevision: string
  hasManifest: boolean
  prefabCount: number
}

export interface TerrainTextureSet {
  albedo: TextureData | null
  normal: TextureData | null
}

/** A path mesh generator's inputs (GenerateRoadMeshes / GenerateRailMeshes): a segment mesh per LOD, bent along each path. */
export interface PathMeshSet {
  meshes: AssetKey[]
  material: AssetKey | null
  /** Roads only: the ring road's material. */
  ringMaterial: AssetKey | null
}

/** One FoliagePlacement (the grass, flowers and pebbles FoliageGrid scatters near the camera). */
export interface FoliageRule {
  name: string
  /** Instances per square metre. */
  density: number
  heightOffset: number
  splat: number
  biome: number
  topologyAny: number
  topologyAll: number
  topologyNot: number
  cutoff: number
  fade: number
  filterScaling: number
  randomScaling: number
  rangeMin: number
  rangeMax: number
  rangeFade: number
  distanceDensity: number
  distanceScaling: number
  material: AssetKey | null
  /** mesh0..mesh2, near to far. */
  meshes: (AssetKey | null)[]
}

/** What the procedural map scene adds on top of placed prefabs: road / rail meshes and the grass rules. */
export interface ProceduralAssets {
  roads: PathMeshSet | null
  rails: PathMeshSet | null
  foliage: FoliageRule[]
  foliageCellSize: number
}

const CLASS_MONOBEHAVIOUR = 114
const PROCEDURAL_SCENE = 'BuildPlayer-Procedural Map'

/**
 * Everything the map viewer asks of the Rust client's bundles, on top of the raw Unity readers:
 * prefab → template, level scene → template, and mesh / material / texture decoding by key.
 */
export class AssetLibrary {
  private manifest = new Map<string, string>()
  /** File name → source prefab paths under assets/content (entity visuals live there). */
  private readonly sourceByName = new Map<string, string[]>()
  private readonly roots = new Map<string, Promise<Map<string, ObjectInfo> | null>>()
  private readonly containers = new Map<string, Promise<Map<string, AssetKey[]>>>()
  private guidPaths: Promise<Map<string, string>> | null = null
  private readonly templates = new Map<string, Promise<TemplateData | null>>()

  private constructor(readonly db: AssetDatabase) {}

  static async open(sources: ByteSource[], onProgress?: (done: number, total: number) => void): Promise<AssetLibrary> {
    const library = new AssetLibrary(await AssetDatabase.open(sources, onProgress))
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

  private sceneRootsOf(sceneNode: string): Promise<Map<string, ObjectInfo> | null> {
    let pending = this.roots.get(sceneNode)
    if (!pending) {
      pending = (async () => {
        const file = await this.db.getFile(sceneNode)
        if (!file) {
          return null
        }
        const roots = await sceneRoots(file)
        const lower = new Map<string, ObjectInfo>()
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
      const key = await this.containerAsset('shared/content.bundle', 'assets/manifest.asset')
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

  /**
   * A prefab's render items, relative to its root, with GUID-referenced visual prefabs merged in.
   * Null when the prefab isn't in any asset scene. `withSkinned` adds animals, people and the like.
   */
  prefab(path: string, withSkinned = false, depth = 0): Promise<TemplateData | null> {
    const lower = path.toLowerCase()
    const key = withSkinned ? `${lower}|skinned` : lower
    let pending = this.templates.get(key)
    if (!pending) {
      pending = this.loadPrefab(lower, withSkinned, depth)
      this.templates.set(key, pending)
    }
    return pending
  }

  private async loadPrefab(lower: string, withSkinned: boolean, depth: number): Promise<TemplateData | null> {
    const template = await this.extractPrefab(lower, withSkinned)
    if (!template || template.refs.length === 0 || depth >= 2) {
      return template
    }
    const guids = await this.guidMap()
    const items = [...template.items]
    const colliders = [...template.colliders]
    // Each extraction numbers its LOD chains from 0: move nested ones past what is already here.
    let chainBase = items.reduce((m, i) => Math.max(m, i.lodChain ?? -1), -1) + 1
    for (const ref of template.refs) {
      const path = guids.get(ref.guid) ?? this.sourcePrefabFor(lower)
      const nested = path && path !== lower ? await this.prefab(path, withSkinned, depth + 1) : null
      if (!nested) {
        continue
      }
      const base = chainBase
      chainBase += nested.items.reduce((m, i) => Math.max(m, i.lodChain ?? -1), -1) + 1
      for (const item of nested.items) {
        items.push({
          ...item,
          lodChain: item.lodChain >= 0 ? item.lodChain + base : -1,
          matrix: multiply(ref.matrix, item.matrix),
          ...(item.bones ? { bones: item.bones.map((x) => multiply(ref.matrix, x)) } : {}),
          lodCenter: transformPoint(ref.matrix, item.lodCenter),
          biomeCenter: transformPoint(ref.matrix, item.biomeCenter),
        })
      }
      for (const collider of nested.colliders) {
        colliders.push({ ...collider, matrix: multiply(ref.matrix, collider.matrix) })
      }
    }
    return { name: template.name, items, refs: [], colliders }
  }

  /**
   * The client's GameManifest only lists some GUIDs; entity prefabs (".../v3_temp_forest/american_beech_a.prefab")
   * share their file name with the visual prefab under assets/content, which is the fallback.
   */
  private sourcePrefabFor(lower: string): string | undefined {
    const name = lower.slice(lower.lastIndexOf('/') + 1)
    return this.sourceByName.get(name)?.[0] ?? this.sourceByName.get(name.replace(/_entity\.prefab$/, '.prefab'))?.[0]
  }

  private async extractPrefab(lower: string, withSkinned: boolean): Promise<TemplateData | null> {
    const found = await this.prefabRoot(lower)
    return found ? extractHierarchy(this.db, found.file, [found.root], lower, { keepRootTransform: false, withSkinned }) : null
  }

  /** The root Transform of a prefab and the scene file it is stored in. */
  async prefabRoot(path: string): Promise<{ file: SerializedFile; root: ObjectInfo } | null> {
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

  /** A hand-built level (e.g. a test island), already in world space. */
  async level(name: string): Promise<TemplateData | null> {
    const sceneNode = `BuildPlayer-${name}`
    const file = await this.db.getFile(sceneNode)
    if (!file) {
      return null
    }
    const roots = await sceneRoots(file)
    return extractHierarchy(this.db, file, [...roots.values()], name, { keepRootTransform: true, skipRootNames: LEVEL_SKIP_ROOTS })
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

  /** The procedural map scene's road / rail mesh generators, foliage grid and foliage placements. */
  procedural(): Promise<ProceduralAssets> {
    this.proceduralAssets ??= this.readProcedural()
    return this.proceduralAssets
  }

  private proceduralAssets: Promise<ProceduralAssets> | null = null

  private async readProcedural(): Promise<ProceduralAssets> {
    const out: ProceduralAssets = { roads: null, rails: null, foliage: [], foliageCellSize: 20 }
    const key = async (file: SerializedFile, pptr: any) => {
      const resolved = await this.db.resolve(file, pptr)
      return resolved ? assetKey(resolved.file, resolved.info.pathID) : null
    }
    const keys = async (file: SerializedFile, list: any[] | undefined) => (await Promise.all((list ?? []).map((p) => key(file, p)))).filter((k): k is string => !!k)
    const scene = await this.db.getFile(PROCEDURAL_SCENE)
    if (scene) {
      for (const info of scene.objectsOfClass(CLASS_MONOBEHAVIOUR)) {
        const script = await this.db.scriptName(scene, info)
        if (script === 'GenerateRoadMeshes') {
          const data = await scene.read(info)
          const meshes = await keys(scene, data.RoadMeshes?.length ? data.RoadMeshes : [data.RoadMesh])
          out.roads = { meshes, material: await key(scene, data.RoadMaterial), ringMaterial: await key(scene, data.RoadRingMaterial) }
        } else if (script === 'GenerateRailMeshes') {
          const data = await scene.read(info)
          const meshes = await keys(scene, data.RailMeshes?.length ? data.RailMeshes : [data.RailMesh])
          out.rails = { meshes, material: await key(scene, data.RailMaterial), ringMaterial: null }
        } else if (script === 'FoliageGrid') {
          const data = await scene.read(info)
          if (data.CellSize > 0) {
            out.foliageCellSize = data.CellSize
          }
        }
      }
    }
    const shared = await this.db.getFile(`${PROCEDURAL_SCENE}.sharedAssets`)
    if (shared) {
      for (const info of shared.objectsOfClass(CLASS_MONOBEHAVIOUR)) {
        if ((await this.db.scriptName(shared, info)) !== 'FoliageSpawn') {
          continue
        }
        const spawn = await shared.read(info)
        const resolved = await this.db.resolve(shared, spawn.Placement)
        if (!resolved) {
          continue
        }
        const p = await resolved.file.read(resolved.info)
        const f = p.Filter ?? {}
        out.foliage.push({
          name: p.m_Name ?? '',
          density: p.Density ?? 0,
          heightOffset: p.HeightOffset ?? 0,
          splat: f.SplatType ?? -1,
          biome: f.BiomeType ?? -1,
          topologyAny: f.TopologyAny ?? -1,
          topologyAll: f.TopologyAll ?? 0,
          topologyNot: f.TopologyNot ?? 0,
          cutoff: p.FilterCutoff ?? 0.5,
          fade: p.FilterFade ?? 0.1,
          filterScaling: p.FilterScaling ?? 1,
          randomScaling: p.RandomScaling ?? 0.2,
          rangeMin: p.Range?.x ?? 0,
          rangeMax: p.Range?.y ?? 1,
          rangeFade: p.RangeFade ?? 0.1,
          distanceDensity: p.DistanceDensity ?? 0,
          distanceScaling: p.DistanceScaling ?? 2,
          material: await key(resolved.file, p.material),
          meshes: [await key(resolved.file, p.mesh0), await key(resolved.file, p.mesh1), await key(resolved.file, p.mesh2)],
        })
      }
    }
    return out
  }

  /** The terrain's albedo / normal Texture2DArrays, the largest LOD that fits `maxSize`. */
  async terrainTextures(bundleName: string, albedoPaths: string[], normalPaths: string[], maxSize: number): Promise<TerrainTextureSet> {
    const load = async (paths: string[]) => {
      for (const path of paths) {
        const key = await this.containerAsset(bundleName, path)
        if (key) {
          const texture = await this.texture(key, maxSize)
          if (texture) {
            return texture
          }
        }
      }
      return null
    }
    return { albedo: await load(albedoPaths), normal: await load(normalPaths) }
  }
}

function multiply(a: number[], b: number[]): number[] {
  const out = new Array<number>(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
  return out
}

function transformPoint(m: number[], p: [number, number, number]): [number, number, number] {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
}

export type { MaterialData, MeshData, TemplateData, TextureData, SerializedFile }
