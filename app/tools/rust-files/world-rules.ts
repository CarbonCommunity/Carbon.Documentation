import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import type { TextureData } from './unity/texture'
import { type Mat4, mat4FromTRS, mat4Identity, mat4Multiply } from './unity/scene-extract'

type Point = [x: number, y: number, z: number]

/** Where the game lets something be. The numbers are bits of grounds, biomes and topologies. */
export interface SpotFilter {
  splat: number
  biome: number
  any: number
  all: number
  not: number
}

/** One step of the game's own map generator, with its settings as they are in the client's files. */
export interface WorldRule {
  /** What it does, such as PlaceMonuments or PlaceDecorUniform. */
  script: string
  name: string
  data: any
  /** Prefabs by the folder the rule names. */
  folders: Record<string, string[]>
}

export interface PlacedAnchor {
  at: Point
  extents: number
  offset: number
  radius: number
  slopeScale: number
}

export interface PlacedChange {
  kind: 'topology' | 'blocked' | 'splatSet' | 'splatRemove' | 'heightSet' | 'heightAdd'
  at: Point
  opacity: number
  radius: number
  fade: number
  /** Bits, the way it changes heights, or by how much. */
  value: number
}

/** What the generator has to know about a prefab to find a place for it. */
export interface PlacedPrefab {
  path: string
  priority: number
  count: number
  /** Bits of the tiers it belongs in. */
  tier: number
  minWorldSize: number
  anchors: PlacedAnchor[]
  filters: { at: Point; filter: SpotFilter; checksBlocked: boolean; radius: number }[]
  checks: { at: Point; extents: number; turns: boolean }[]
  changes: PlacedChange[]
  rotate: [min: Point, max: Point] | null
  scale: [min: Point, max: Point] | null
  align: { normal: number; gradient: number } | null
  swims: boolean
  /** Where roads and the like come in. */
  links: { at: Point; type: number }[]
  /** How far its land reaches from the middle, or 0 without any. */
  reach: number
  /** Ends that fit together, for cliffs in a row. */
  sockets: { at: Point; isMale: boolean }[]
}

export interface WorldRules {
  rules: WorldRule[]
  prefabs: Record<string, PlacedPrefab>
}

export interface StampPicture {
  width: number
  height: number
  /** RGBA, the first row in the south. */
  pixels: Uint8Array
}

/** The land that comes with a monument. */
export interface PrefabStamp {
  size: Point
  extents: Point
  offset: Point
  radius: number
  fade: number
  splatMask: number
  biomeMask: number
  topologyMask: number
  removesTopology: boolean
  cliffSplat: boolean
  cliffTopology: boolean
  height?: StampPicture
  blend?: StampPicture
  splat0?: StampPicture
  splat1?: StampPicture
  alpha?: StampPicture
  biome?: StampPicture
  topology?: StampPicture
}

/** What a library has to be able to do for this. */
export interface RuleSource {
  db: AssetSource
  paths: string[]
  prefabRoot(path: string): Promise<{ file: AssetFile; root: AssetObject } | null>
  pictureOf(guid: string): Promise<TextureData | null>
  prefabOf(guid: string): Promise<string | undefined>
}

const CLASS_MONOBEHAVIOUR = 114
const PLACERS = /^(Place|GenerateRoadRing|GenerateRailRing)/
const FOLDER = 'assets/bundled/prefabs/autospawn/'
const point = (v: any): Point => [v?.x ?? 0, v?.y ?? 0, v?.z ?? 0]
const bits = (v: any, none = 0) => (v?.m_Mask ?? v ?? none) as number

export const spotFilter = (x: any): SpotFilter => ({ splat: x?.SplatType ?? -1, biome: x?.BiomeType ?? -1, any: x?.TopologyAny ?? -1, all: x?.TopologyAll ?? 0, not: x?.TopologyNot ?? 0 })

/** Reads the steps of the game's generator, in the order it goes through them, and every prefab they place. */
export async function readWorldRules(source: RuleSource, scene: AssetFile): Promise<WorldRules> {
  const { db } = source
  const rules: WorldRule[] = []
  let setup: any = null
  for (const info of scene.objectsOfClass(CLASS_MONOBEHAVIOUR)) {
    if ((await db.scriptName(scene, info)) !== 'WorldSetup') continue
    const owner = await db.resolve(scene, (await scene.read(info)).m_GameObject)
    const transform = owner && (await db.resolve(scene, (await scene.read(owner.info)).m_Component[0].component))
    setup = transform && (await scene.read(transform.info))
  }
  const wanted = new Set<string>()
  const inFolders = (value: unknown) => {
    const out: Record<string, string[]> = {}
    const look = (x: any) => {
      if (Array.isArray(x)) x.forEach(look)
      else if (x && typeof x === 'object') {
        for (const key of ['ResourceFolder', 'Folder']) {
          for (const folder of typeof x[key] === 'string' ? x[key].split(',') : []) {
            const start = `${FOLDER}${folder.trim().toLowerCase()}/`
            if (folder.trim()) out[folder.trim()] = source.paths.filter((path) => path.startsWith(start) && path.endsWith('.prefab'))
          }
        }
        Object.values(x).forEach(look)
      }
    }
    look(value)
    return out
  }
  for (const child of setup?.m_Children ?? []) {
    const transform = await db.resolve(scene, child)
    const owner = transform && (await db.resolve(scene, (await scene.read(transform.info)).m_GameObject))
    const data = owner && (await scene.read(owner.info))
    if (!data?.m_IsActive) continue
    for (const { component } of data.m_Component) {
      const script = await db.resolve(scene, component)
      if (script?.info.classID !== CLASS_MONOBEHAVIOUR) continue
      const name = await db.scriptName(scene, script.info)
      if (!PLACERS.test(name)) continue
      const all = await scene.read(script.info)
      if (all.m_Enabled === 0 || all.m_Enabled === false) continue
      const fields = Object.fromEntries(Object.entries(all).filter(([key]) => !key.startsWith('m_')))
      const folders = inFolders(fields)
      Object.values(folders).flat().forEach((x) => wanted.add(x))
      rules.push({ script: name, name: data.m_Name, data: JSON.parse(JSON.stringify(fields, (_, v) => (typeof v === 'bigint' ? undefined : v))), folders })
    }
  }
  const prefabs: Record<string, PlacedPrefab> = {}
  const left = [...wanted]
  // A few at a time: they wait for the disk more than anything else.
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let path = left.pop(); path; path = left.pop()) {
      const found = await readPlaced(source, path).catch(() => null)
      if (found) prefabs[path] = found
    }
  }))
  return { rules, prefabs }
}

/** Every script of a prefab that is about where it goes, with its place in it. */
async function eachScript(source: RuleSource, path: string, run: (name: string, read: () => Promise<any>, at: Point, isRoot: boolean) => Promise<void>) {
  const { db } = source
  const found = await source.prefabRoot(path)
  if (!found) return false
  const walk = async (file: AssetFile, info: AssetObject, parent: Mat4, depth: number): Promise<void> => {
    const transform = await file.read(info)
    const matrix = depth ? mat4Multiply(parent, mat4FromTRS(transform.m_LocalPosition, transform.m_LocalRotation, transform.m_LocalScale)) : mat4Identity()
    const owner = await db.resolve(file, transform.m_GameObject)
    if (!owner) return
    // Only a script's own name says whether it is of any use here, so the rest never gets read.
    for (const { component } of (await owner.file.readUntil(owner.info, 'm_Component')).m_Component) {
      const script = await db.resolve(owner.file, component)
      if (script?.info.classID !== CLASS_MONOBEHAVIOUR) continue
      const name = await db.scriptName(script.file, script.info)
      if (/^(Terrain(?!Collision)|Decor|Monument|PrefabParameters)/.test(name)) await run(name, () => script.file.read(script.info), [matrix[12], matrix[13], matrix[14]], !depth)
    }
    await Promise.all((transform.m_Children ?? []).map(async (child: any) => {
      const next = await db.resolve(file, child)
      if (next) await walk(next.file, next.info, matrix, depth + 1)
    }))
  }
  await walk(found.file, found.root, mat4Identity(), 0)
  return true
}

const CHANGES: Record<string, [kind: PlacedChange['kind'], field: string]> = {
  TerrainTopologyAdd: ['topology', 'TopologyType'],
  TerrainPlacementBlocked: ['blocked', ''],
  TerrainSplatSet: ['splatSet', 'SplatType'],
  TerrainSplatRemove: ['splatRemove', 'SplatType'],
  TerrainHeightSet: ['heightSet', 'HeightMode'],
  TerrainHeightAdd: ['heightAdd', 'Delta'],
}

/** What the scripts of a prefab say about where it can stand, and how high. */
export async function readPlaced(source: RuleSource, path: string): Promise<PlacedPrefab | null> {
  const out: PlacedPrefab = { path, priority: 2, count: 1, tier: -1, minWorldSize: 0, anchors: [], filters: [], checks: [], changes: [], rotate: null, scale: null, align: null, swims: false, links: [], reach: 0, sockets: [] }
  const isThere = await eachScript(source, path, async (name, read, at, isRoot) => {
    const change = CHANGES[name]
    if (change) {
      const x = await read()
      out.changes.push({ kind: change[0], at, opacity: x.Opacity ?? 1, radius: x.Radius ?? 0, fade: x.Fade ?? 0, value: change[1] ? bits(x[change[1]]) : 0 })
    } else if (name === 'TerrainAnchor') {
      const x = await read()
      out.anchors.push({ at, extents: x.Extents ?? 1, offset: x.Offset ?? 0, radius: x.Radius ?? 0, slopeScale: x.SlopeScale ?? 0 })
    } else if (name === 'TerrainFilter') {
      const x = await read()
      out.filters.push({ at, filter: spotFilter(x.Filter), checksBlocked: !!(x.CheckPlacementMap ?? 1), radius: x.CheckTopologyRadius ?? 0 })
    } else if (name === 'TerrainCheck') {
      const x = await read()
      out.checks.push({ at, extents: x.Extents ?? 1, turns: !!(x.Rotate ?? 1) })
    } else if (name === 'TerrainPathConnect') out.links.push({ at, type: (await read()).Type ?? 0 })
    else if (name === 'DecorSwim') out.swims = true
    else if (name === 'DecorSocketMale' || name === 'DecorSocketFemale') out.sockets.push({ at, isMale: name === 'DecorSocketMale' })
    else if (name === 'DecorRotate') {
      const x = await read()
      out.rotate = [point(x.MinRotation), point(x.MaxRotation)]
    } else if (name === 'DecorScale') {
      const x = await read()
      out.scale = [point(x.MinScale), point(x.MaxScale)]
    } else if (name === 'DecorAlign') {
      const x = await read()
      out.align = { normal: x.NormalAlignment ?? 1, gradient: x.GradientAlignment ?? 1 }
    } else if (isRoot && name === 'PrefabParameters') {
      const x = await read()
      out.priority = x.Priority ?? 2
      out.count = x.Count ?? 1
    } else if (isRoot && name === 'MonumentInfo') {
      const x = await read()
      out.tier = x.Tier ?? -1
      out.minWorldSize = x.MinWorldSize ?? 0
      const [middle, half] = [point(x.Bounds?.m_Center), point(x.Bounds?.m_Extent)]
      out.reach ||= Math.hypot(Math.abs(middle[0]) + half[0], Math.abs(middle[2]) + half[2])
    } else if (name === 'Monument') {
      const x = await read()
      out.reach = (x.Radius || x.extents?.x || 0) + Math.hypot(x.offset?.x ?? 0, x.offset?.z ?? 0)
    }
  })
  return isThere ? out : null
}

const PICTURES = { height: 'heightmap', blend: 'blendmap', splat0: 'splatmap0', splat1: 'splatmap1', alpha: 'alphamap', biome: 'biomemap', topology: 'topologymap' } as const

/** The land a monument brings along. Null for a prefab without any. */
export async function readStamp(source: RuleSource, path: string): Promise<PrefabStamp | null> {
  let data: any = null
  await eachScript(source, path, async (name, read) => {
    if (name === 'Monument') data = await read()
  })
  if (!data) return null
  const out: PrefabStamp = {
    size: point(data.size),
    extents: point(data.extents),
    offset: point(data.offset),
    radius: data.Radius || data.extents?.x || 0,
    fade: data.Fade ?? 10,
    splatMask: data.SplatMask ?? 0,
    biomeMask: data.BiomeMask ?? 0,
    topologyMask: data.TopologyMask ?? 0,
    removesTopology: !!data.RemoveExistingTopology,
    cliffSplat: !!(data.AutoCliffSplat ?? 1),
    cliffTopology: !!(data.AutoCliffTopology ?? 1),
  }
  const isWanted: Record<keyof typeof PICTURES, boolean> = { height: !!data.HeightMap, blend: !!data.HeightMap, splat0: !!out.splatMask, splat1: !!out.splatMask, alpha: !!data.AlphaMap, biome: !!out.biomeMask, topology: !!out.topologyMask }
  await Promise.all((Object.keys(PICTURES) as (keyof typeof PICTURES)[]).map(async (key) => {
    const guid = data[PICTURES[key]]?.guid
    if (!guid || !isWanted[key]) return
    const texture = await source.pictureOf(guid)
    if (!texture || texture.format !== 'RGBA8') return
    const { width, height } = texture
    out[key] = { width, height, pixels: texture.mips[0].slice(0, width * height * 4) }
  }))
  return out
}
