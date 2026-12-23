import type { AssetFile, AssetObject, AssetSource } from '../asset-source'
import { type AssetKey, assetKey } from './asset-database'
import { builtinMeshKey } from './builtin-meshes'
import type { PPtr } from './serialized-file'

/** One drawable: a mesh + materials at a transform, visible for a camera-distance band. */
export interface RenderItem {
  mesh: AssetKey
  /** One material per submesh (null where unresolved). */
  materials: (AssetKey | null)[]
  /** Column-major 4x4, relative to the template root (world space for levels). */
  matrix: number[]
  lodMin: number
  lodMax: number
  /**
   * Position in its LOD chain, nearest first: 0 is the finest. Counts empty states too, so content
   * that only shows from afar (its nearest state draws nothing) is never level 0. Monument HLOD
   * replacements sit past every level (HLOD_LEVEL).
   */
  lodLevel: number
  /** Which LOD chain (LOD component, LODGroup or MeshLOD) this level belongs to, -1 for none. */
  lodChain: number
  /** Point LOD distances are measured from, in template space. */
  lodCenter: [number, number, number]
  /** TerrainBiome bits this is shown in (BiomeVisuals), 0 = shown in every biome. */
  biome: number
  /** Where the owning BiomeVisuals samples the biome map, in template space. */
  biomeCenter: [number, number, number]
  castShadows: boolean
  /**
   * Monument HLOD (LODMasterMesh): content under a master mesh is only drawn closer than this to
   * hlodCenter; past it the master's merged replacement mesh takes over. Absent when not under one.
   */
  hlodMax?: number
  hlodCenter?: [number, number, number]
  /** Its place in `nodes`, and those of its bones (-1 for one that isn't there). Only when the template has them. */
  node?: number
  boneNodes?: number[]
  /** Only for meshes that follow a skeleton: a column-major 4x4 per bone, where the prefab has it, relative to the template root. */
  bones?: number[][]
}

/** An object of the prefab, for what moves it. */
export interface RigNode {
  /** Names from below the root down to it, with slashes. The root's is empty. */
  path: string
  /** -1 for the root. */
  parent: number
  position: [number, number, number]
  rotation: [number, number, number, number]
  scale: [number, number, number]
}

/** A nested prefab referenced by GUID (TreeEntity.prefab and friends keep their visuals in another prefab). */
export interface PrefabRef {
  guid: string
  matrix: number[]
}

/**
 * A solid collider, for walking. Boxes are the unit cube (-0.5..0.5) under `matrix`; spheres and
 * capsules are boxed too, which is close enough to stand on and bump into. Meshes are triangle soup.
 */
export interface ColliderData {
  kind: 'box' | 'mesh'
  /** Column-major 4x4, relative to the template root (world space for levels). */
  matrix: number[]
  mesh?: AssetKey
}

export interface TemplateData {
  name: string
  items: RenderItem[]
  refs: PrefabRef[]
  colliders: ColliderData[]
  /** Only when what follows a skeleton was asked for. Parents come before their children. */
  nodes?: RigNode[]
}

const CLASS_GAMEOBJECT = 1
const CLASS_TRANSFORM = 4
const CLASS_MESHRENDERER = 23
const CLASS_MESHFILTER = 33
const CLASS_MONOBEHAVIOUR = 114
const CLASS_MESHCOLLIDER = 64
const CLASS_BOXCOLLIDER = 65
const CLASS_SPHERECOLLIDER = 135
const CLASS_CAPSULECOLLIDER = 136
/**
 * Rust layers a player collides with: Default, Deployed, Player_Movement, Vehicle_World, World,
 * Construction, Vehicle_Large, Prevent_Movement, Tree. Triggers, clutter, debris, AI and
 * Prevent_Building volumes are walked through.
 */
const SOLID_LAYERS = new Set([0, 8, 12, 15, 16, 21, 27, 28, 30])
const NO_ROTATION = { x: 0, y: 0, z: 0, w: 1 }
const CLASS_LODGROUP = 205
const CLASS_SKINNEDMESHRENDERER = 137
const CLASS_RECTTRANSFORM = 224

const SHADOWS_ONLY = 3
// Unity derives LOD switch distances from screen height; this is the vertical FOV we assume (Rust's default).
const ASSUMED_FOV_DEGREES = 75

const BIOME_FIELDS: [string, number][] = [
  ['Arid', 1],
  ['Temperate', 2],
  ['Tundra', 4],
  ['Arctic', 8],
]
const BIOME_TEMPERATE = 2
/** BiomeVisuals has no jungle field: the jungle gets the temperate variant. */
const BIOME_JUNGLE = 16

export type Mat4 = Float64Array

export function mat4Identity(): Mat4 {
  const m = new Float64Array(16)
  m[0] = m[5] = m[10] = m[15] = 1
  return m
}

export function mat4FromTRS(p: any, q: any, s: any): Mat4 {
  const { x, y, z, w } = q
  const x2 = x + x
  const y2 = y + y
  const z2 = z + z
  const xx = x * x2
  const xy = x * y2
  const xz = x * z2
  const yy = y * y2
  const yz = y * z2
  const zz = z * z2
  const wx = w * x2
  const wy = w * y2
  const wz = w * z2
  const m = new Float64Array(16)
  m[0] = (1 - (yy + zz)) * s.x
  m[1] = (xy + wz) * s.x
  m[2] = (xz - wy) * s.x
  m[4] = (xy - wz) * s.y
  m[5] = (1 - (xx + zz)) * s.y
  m[6] = (yz + wx) * s.y
  m[8] = (xz + wy) * s.z
  m[9] = (yz - wx) * s.z
  m[10] = (1 - (xx + yy)) * s.z
  m[12] = p.x
  m[13] = p.y
  m[14] = p.z
  m[15] = 1
  return m
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
  return out
}

function translation(m: Mat4): [number, number, number] {
  return [m[12], m[13], m[14]]
}

interface NodeInfo {
  rig: number
  goPathID: bigint
  matrix: Mat4
  biome: number
  biomeCenter: [number, number, number]
  meshFilter: PPtr | null
  renderer: { pathID: bigint; data: any; isSkinned: boolean } | null
  /** Without materials of its own a level has the renderer's. */
  meshLOD: { distance: number; mesh: PPtr; materials?: PPtr[] }[] | null
  cullDistance: number
  isDecal: boolean
  isImpostor: boolean
}

/** lodLevel of a monument's HLOD replacement mesh: coarser than any LOD component's level. */
export const HLOD_LEVEL = 1000

interface LodRange {
  min: number
  max: number
  /** Position in the LOD chain, nearest first (see RenderItem.lodLevel). */
  level: number
  center: [number, number, number]
  /** Which LOD component this range came from, so impostor ranges can be handed to their siblings. */
  group: number
}

/** A LODMasterMesh: its replacement renderer takes over from its child LOD components past distance. */
interface MasterMesh {
  replacement: bigint | null
  distance: number
  center: [number, number, number]
  children: bigint[]
}

export interface ExtractOptions {
  /** Skip these root GameObject names (level scenes carry cameras, sky domes, water systems…). */
  skipRootNames?: Set<string>
  /** Levels keep each root's own transform; prefab templates treat the root as the origin. */
  keepRootTransform: boolean
  /** Also what follows a skeleton, like animals and people. The map has no use for those. */
  withSkinned?: boolean
  /** Keeps meshes none of whose materials are in the game's files. */
  withBare?: boolean
}

/**
 * Walks a GameObject hierarchy in a scene file and produces render items, resolving Rust's own LOD
 * components (RendererLOD, MeshLOD, TreeLOD, MeshCull), Unity LODGroups and BiomeVisuals variants.
 */
export async function extractHierarchy(db: AssetSource, file: AssetFile, roots: AssetObject[], name: string, options: ExtractOptions): Promise<TemplateData> {
  const nodes: NodeInfo[] = []
  const rendererRanges = new Map<bigint, LodRange>()
  const biomeVariants = new Map<bigint, { biome: number; center: [number, number, number] }>()
  const lodGroups: { group: any; matrix: Mat4 }[] = []
  const refs: PrefabRef[] = []
  const colliders: ColliderData[] = []
  const masters: MasterMesh[] = []
  /** Transform → where it is, for the bones of skinned meshes. */
  const transforms = new Map<bigint, Mat4>()
  const rig: RigNode[] = []
  /** Transform → its place in the rig. */
  const rigPlaces = new Map<bigint, number>()
  /** LOD component → the node it sits on, and the renderers it switches (RendererLOD and kin). */
  const componentNodes = new Map<bigint, NodeInfo>()
  const componentRenderers = new Map<bigint, bigint[]>()
  let nextGroup = 0

  const readLocal = async (pptr: PPtr | null | undefined) => {
    if (!pptr || pptr.m_FileID !== 0 || pptr.m_PathID === 0n) {
      return null
    }
    const info = file.getObject(pptr.m_PathID)
    return info ? { info, data: await file.read(info) } : null
  }

  const visit = async (transformInfo: AssetObject, parent: Mat4, biome: number, biomeCenter: [number, number, number], isRoot: boolean, dormant: boolean, above = -1) => {
    if (transformInfo.classID === CLASS_RECTTRANSFORM) {
      return // UI
    }
    const transform = await file.read(transformInfo)
    const go = await readLocal(transform.m_GameObject)
    // Asset scenes store every prefab root disabled; only the hierarchy below it counts.
    const ignoreActive = isRoot && !options.keepRootTransform
    if (!go || go.info.classID !== CLASS_GAMEOBJECT) {
      return
    }
    // BiomeVisuals turns its variants on and off itself, so most are stored disabled.
    const variant = biomeVariants.get(go.info.pathID)
    if (!go.data.m_IsActive && !ignoreActive) {
      if (!variant) {
        return
      }
      dormant = true
    }
    if (isRoot && options.skipRootNames?.has(go.data.m_Name)) {
      return
    }

    const local = mat4FromTRS(transform.m_LocalPosition, transform.m_LocalRotation, transform.m_LocalScale)
    const matrix = isRoot && !options.keepRootTransform ? mat4Identity() : mat4Multiply(parent, local)
    transforms.set(transformInfo.pathID, matrix)
    const place = options.withSkinned ? rig.length : -1
    if (options.withSkinned) {
      const { m_LocalPosition: p, m_LocalRotation: q, m_LocalScale: s } = transform
      const stem = above >= 0 ? rig[above].path : ''
      rigPlaces.set(transformInfo.pathID, place)
      rig.push(
        isRoot
          ? { path: '', parent: -1, position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }
          : { path: stem ? `${stem}/${go.data.m_Name}` : go.data.m_Name, parent: above, position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w], scale: [s.x, s.y, s.z] }
      )
    }
    if (variant) {
      biome = biome === 0 ? variant.biome : biome & variant.biome
      if (biome === 0) {
        return // A variant inside a variant of other biomes never shows.
      }
      biomeCenter = variant.center
    }

    const node: NodeInfo = { rig: place, goPathID: go.info.pathID, matrix, biome, biomeCenter, meshFilter: null, renderer: null, meshLOD: null, cullDistance: Infinity, isDecal: false, isImpostor: false }
    const position = translation(matrix)

    for (const entry of go.data.m_Component ?? []) {
      const pptr: PPtr = entry.component
      if (pptr.m_FileID !== 0) {
        continue
      }
      const info = file.getObject(pptr.m_PathID)
      if (!info) {
        continue
      }
      switch (info.classID) {
        case CLASS_MESHFILTER:
          node.meshFilter = (await file.read(info)).m_Mesh
          break
        case CLASS_MESHRENDERER:
          node.renderer = { pathID: info.pathID, data: await file.read(info), isSkinned: false }
          break
        case CLASS_SKINNEDMESHRENDERER:
          if (options.withSkinned) {
            node.renderer = { pathID: info.pathID, data: await file.read(info), isSkinned: true }
            node.meshFilter = node.renderer.data.m_Mesh
          }
          break
        case CLASS_BOXCOLLIDER:
        case CLASS_SPHERECOLLIDER:
        case CLASS_CAPSULECOLLIDER:
        case CLASS_MESHCOLLIDER: {
          // Colliders and nested prefabs carry no biome: only the variants enabled in the asset add theirs.
          if (dormant || !SOLID_LAYERS.has(go.data.m_Layer ?? 0)) {
            break
          }
          const c = await file.read(info)
          if (c.m_IsTrigger || c.m_Enabled === 0 || c.m_Enabled === false) {
            break
          }
          if (info.classID === CLASS_MESHCOLLIDER) {
            const resolved = await db.resolve(file, c.m_Mesh)
            if (resolved) {
              colliders.push({ kind: 'mesh', matrix: Array.from(matrix), mesh: assetKey(resolved.file, resolved.info.pathID) })
            }
            break
          }
          const center = c.m_Center ?? { x: 0, y: 0, z: 0 }
          let size: { x: number; y: number; z: number }
          if (info.classID === CLASS_BOXCOLLIDER) {
            size = c.m_Size ?? { x: 1, y: 1, z: 1 }
          } else {
            const d = Math.max(0, (c.m_Radius ?? 0.5) * 2)
            size = { x: d, y: d, z: d }
            if (info.classID === CLASS_CAPSULECOLLIDER) {
              const length = Math.max(d, c.m_Height ?? d)
              if (c.m_Direction === 0) size.x = length
              else if (c.m_Direction === 2) size.z = length
              else size.y = length
            }
          }
          if (size.x > 0 && size.y > 0 && size.z > 0) {
            colliders.push({ kind: 'box', matrix: Array.from(mat4Multiply(matrix, mat4FromTRS(center, NO_ROTATION, size))) })
          }
          break
        }
        case CLASS_LODGROUP:
          lodGroups.push({ group: await file.read(info), matrix })
          break
        case CLASS_MONOBEHAVIOUR: {
          componentNodes.set(info.pathID, node)
          const script = await db.scriptName(file, info)
          switch (script) {
            case 'RendererLOD':
            case 'TreeLOD':
            case 'MeshTreeLOD': {
              const mb = await file.read(info)
              // Folded into one object: the levels have no renderers, but a mesh and materials for this one.
              if ((mb.States ?? []).some((state: any) => isFolded(file, state))) {
                node.meshLOD = mb.States.map((state: any) => ({ distance: state.distance, mesh: state.stateMesh, materials: state.stateMaterials }))
                break
              }
              applyStates(mb.States ?? [], (state) => state.renderer, rendererRanges, position, nextGroup++)
              const switched: bigint[] = []
              for (const state of mb.States ?? []) {
                const r: PPtr | undefined = state.renderer
                if (r && r.m_FileID === 0 && r.m_PathID !== 0n) {
                  switched.push(r.m_PathID)
                }
              }
              componentRenderers.set(info.pathID, switched)
              break
            }
            case 'LODMasterMesh': {
              const mb = await file.read(info)
              const replacement: PPtr | undefined = mb.ReplacementMesh
              masters.push({
                replacement: replacement && replacement.m_FileID === 0 && replacement.m_PathID !== 0n ? replacement.m_PathID : null,
                distance: typeof mb.Distance === 'number' && mb.Distance > 0 ? mb.Distance : 100,
                // Rust's LOD components measure from their own transform, like RendererLOD above.
                center: position,
                children: (mb.ChildComponents ?? []).filter((p: PPtr) => p && p.m_FileID === 0 && p.m_PathID !== 0n).map((p: PPtr) => p.m_PathID),
              })
              break
            }
            case 'MeshLOD': {
              const mb = await file.read(info)
              node.meshLOD = (mb.States ?? []).map((s: any) => ({ distance: s.distance, mesh: s.mesh }))
              break
            }
            case 'MeshCull': {
              const mb = await file.read(info)
              node.cullDistance = mb.Distance ?? Infinity
              break
            }
            case 'BiomeVisuals': {
              const mb = await file.read(info)
              for (const [field, bit] of BIOME_FIELDS) {
                const target: PPtr | undefined = mb[field]
                if (target && target.m_FileID === 0 && target.m_PathID !== 0n) {
                  // Biomes often share a variant: one road for everything but the arctic.
                  const shared = biomeVariants.get(target.m_PathID)?.biome ?? 0
                  biomeVariants.set(target.m_PathID, { biome: shared | bit | (bit === BIOME_TEMPERATE ? BIOME_JUNGLE : 0), center: position })
                }
              }
              break
            }
            case 'DeferredMeshDecal':
              node.isDecal = true
              break
            case 'Impostor':
              node.isImpostor = true
              break
            default:
              // Entities whose visuals live in a separate prefab (TreeEntity, BushEntity…).
              if (!dormant && script.endsWith('Entity')) {
                const mb = await file.read(info)
                const guid = mb.prefab?.guid
                if (typeof guid === 'string' && guid.length > 0) {
                  refs.push({ guid, matrix: Array.from(matrix) })
                }
              }
              break
          }
          break
        }
      }
    }
    nodes.push(node)

    for (const child of transform.m_Children ?? []) {
      const info = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (info && (info.classID === CLASS_TRANSFORM || info.classID === CLASS_RECTTRANSFORM)) {
        await visit(info, matrix, biome, biomeCenter, false, dormant, place)
      }
    }
  }

  const origin: [number, number, number] = [0, 0, 0]
  for (const root of roots) {
    await visit(root, mat4Identity(), 0, origin, true, false)
  }

  // Unity LODGroups: convert screen-relative heights into distances for the assumed FOV.
  const fovFactor = 2 * Math.tan(((ASSUMED_FOV_DEGREES / 2) * Math.PI) / 180)
  for (const { group, matrix } of lodGroups) {
    // Unity measures the group's size in world units: its local size times the largest axis scale.
    const scale = Math.max(Math.hypot(matrix[0], matrix[1], matrix[2]), Math.hypot(matrix[4], matrix[5], matrix[6]), Math.hypot(matrix[8], matrix[9], matrix[10]))
    const size: number = (group.m_Size ?? 1) * scale
    const ref = group.m_LocalReferencePoint ?? { x: 0, y: 0, z: 0 }
    const center: [number, number, number] = [
      matrix[0] * ref.x + matrix[4] * ref.y + matrix[8] * ref.z + matrix[12],
      matrix[1] * ref.x + matrix[5] * ref.y + matrix[9] * ref.z + matrix[13],
      matrix[2] * ref.x + matrix[6] * ref.y + matrix[10] * ref.z + matrix[14],
    ]
    let previous = 0
    const groupId = nextGroup++
    const lods = group.m_LODs ?? []
    for (let level = 0; level < lods.length; level++) {
      const lod = lods[level]
      const height = Math.max(lod.screenRelativeHeight, 1e-4)
      const distance = size / (height * fovFactor)
      for (const r of lod.renderers ?? []) {
        const pptr: PPtr = r.renderer
        if (pptr && pptr.m_FileID === 0 && pptr.m_PathID !== 0n && !rendererRanges.has(pptr.m_PathID)) {
          rendererRanges.set(pptr.m_PathID, { min: previous, max: distance, level, center, group: groupId })
        }
      }
      previous = distance
    }
  }

  // Monument HLODs: the replacement shows from the master's distance out; what its child LOD
  // components switch only draws inside it. Both measure from the same point, so they never overlap.
  type HlodLimit = { max: number; center: [number, number, number]; replacement: bigint; drawn: boolean }
  const hlodChildren = new Map<bigint, HlodLimit>()
  const hlodNodes = new Map<NodeInfo, HlodLimit>()
  const hlodReplacements = new Map<bigint, HlodLimit>()
  const hlodItems: { item: RenderItem; limit: HlodLimit }[] = []
  for (const master of masters) {
    if (master.replacement === null) {
      continue
    }
    const limit: HlodLimit = { max: master.distance, center: master.center, replacement: master.replacement, drawn: false }
    hlodReplacements.set(master.replacement, limit)
    for (const child of master.children) {
      const switched = componentRenderers.get(child)
      if (switched) {
        for (const r of switched) {
          hlodChildren.set(r, limit)
        }
      } else {
        const node = componentNodes.get(child)
        if (node) {
          hlodNodes.set(node, limit)
        }
      }
    }
    const existing = rendererRanges.get(master.replacement)
    rendererRanges.set(master.replacement, {
      min: master.distance,
      max: Math.max(existing?.max ?? Infinity, master.distance),
      level: HLOD_LEVEL,
      center: master.center,
      group: nextGroup++,
    })
  }

  // Impostors are octahedral billboards drawn by a custom shader; the last real mesh LOD stands in for them.
  const impostorRanges = new Map<number, LodRange>()
  for (const node of nodes) {
    const range = node.isImpostor && node.renderer ? rendererRanges.get(node.renderer.pathID) : undefined
    if (range) {
      impostorRanges.set(range.group, range)
    }
  }

  const items: RenderItem[] = []
  const rangeItems: { item: RenderItem; range: LodRange; cull: number }[] = []
  for (const node of nodes) {
    const renderer = node.renderer
    if (!renderer || node.isImpostor || renderer.data.m_CastShadows === SHADOWS_ONLY) {
      continue
    }
    const range = rendererRanges.get(renderer.pathID)
    // LOD components keep their renderers disabled in the asset and enable them at runtime.
    if (!renderer.data.m_Enabled && !range) {
      continue
    }
    const materialsOf = async (pointers: PPtr[] | undefined) => {
      const keys: (AssetKey | null)[] = []
      for (const m of pointers ?? []) {
        const resolved = await db.resolve(file, m)
        keys.push(resolved ? assetKey(resolved.file, resolved.info.pathID) : null)
      }
      return keys
    }
    // DeferredMeshDecal renderers are meshes laid on the surface below (monument roads and paving,
    // oil rig deck markings), often mixed with ordinary submeshes: MaterialFactory draws their decal
    // submeshes as depth-offset overlays. Dropping them loses the roads, which only the far LOD bakes in.
    const materials = await materialsOf(renderer.data.m_Materials)
    if (!options.withBare && materials.every((m) => m === null)) {
      continue
    }
    const matrix = Array.from(node.matrix)
    const position = translation(node.matrix)
    const castShadows = renderer.data.m_CastShadows !== 0
    const hlod = hlodChildren.get(renderer.pathID) ?? hlodNodes.get(node)
    const base = {
      materials,
      matrix,
      biome: node.biome,
      biomeCenter: node.biomeCenter,
      castShadows,
      ...(hlod ? { hlodMax: hlod.max, hlodCenter: hlod.center } : {}),
      ...(options.withSkinned ? { node: node.rig } : {}),
      ...(renderer.isSkinned ? { boneNodes: (renderer.data.m_Bones ?? []).map((x: PPtr) => rigPlaces.get(x.m_PathID) ?? -1) } : {}),
      ...(renderer.isSkinned ? { bones: (renderer.data.m_Bones ?? []).map((x: PPtr) => Array.from(transforms.get(x.m_PathID) ?? node.matrix)) } : {}),
    }
    const itemsBefore = items.length

    if (node.meshLOD && node.meshLOD.length > 0) {
      const states = [...node.meshLOD].sort((a, b) => a.distance - b.distance)
      const chain = nextGroup++
      for (let i = 0; i < states.length; i++) {
        const resolved = await db.resolve(file, states[i].mesh)
        if (!resolved) {
          continue
        }
        const max = Math.min(i + 1 < states.length ? states[i + 1].distance : Infinity, node.cullDistance)
        const own = await materialsOf(states[i].materials)
        items.push({ ...base, ...(own.length ? { materials: own } : {}), mesh: assetKey(resolved.file, resolved.info.pathID), lodMin: states[i].distance, lodMax: max, lodLevel: i, lodChain: chain, lodCenter: position })
      }
      if (hlod) {
        for (let i = itemsBefore; i < items.length; i++) {
          hlodItems.push({ item: items[i], limit: hlod })
        }
      }
      const replacedLod = hlodReplacements.get(renderer.pathID)
      if (replacedLod && items.length > itemsBefore) {
        replacedLod.drawn = true
      }
      continue
    }

    const resolved = await db.resolve(file, node.meshFilter)
    const mesh = resolved ? assetKey(resolved.file, resolved.info.pathID) : builtinMeshKey(file, node.meshFilter)
    if (!mesh) {
      continue
    }
    const item: RenderItem = {
      ...base,
      mesh,
      lodMin: range?.min ?? 0,
      lodMax: Math.min(range?.max ?? Infinity, node.cullDistance),
      lodLevel: range?.level ?? 0,
      lodChain: range?.group ?? -1,
      lodCenter: range?.center ?? position,
    }
    items.push(item)
    if (range) {
      rangeItems.push({ item, range, cull: node.cullDistance })
    }
    if (hlod) {
      hlodItems.push({ item, limit: hlod })
    }
    const replaced = hlodReplacements.get(renderer.pathID)
    if (replaced) {
      replaced.drawn = true
    }
  }

  // A master whose replacement mesh didn't resolve leaves its children unlimited, rather than
  // letting the monument vanish past the switch distance.
  for (const { item, limit } of hlodItems) {
    if (!limit.drawn) {
      delete item.hlodMax
      delete item.hlodCenter
    }
  }

  for (const { item, range, cull } of rangeItems) {
    const impostor = impostorRanges.get(range.group)
    if (impostor && Math.abs(range.max - impostor.min) < 1e-3) {
      item.lodMax = Math.min(impostor.max, cull)
    }
  }

  return { name, items, refs, colliders, ...(options.withSkinned ? { nodes: rig } : {}) }
}

const isSet = (pptr: PPtr | null | undefined): pptr is PPtr => !!pptr && pptr.m_PathID !== 0n

function isFolded(file: AssetFile, state: any) {
  return isSet(state.stateMesh) && !(isSet(state.renderer) && file.getObject(state.renderer.m_PathID))
}

function applyStates(states: any[], rendererOf: (state: any) => PPtr | undefined, ranges: Map<bigint, LodRange>, center: [number, number, number], group: number) {
  const sorted = [...states].sort((a, b) => a.distance - b.distance)
  for (let i = 0; i < sorted.length; i++) {
    const pptr = rendererOf(sorted[i])
    if (!pptr || pptr.m_FileID !== 0 || pptr.m_PathID === 0n) {
      continue
    }
    const max = i + 1 < sorted.length ? sorted[i + 1].distance : Infinity
    const existing = ranges.get(pptr.m_PathID)
    if (existing) {
      existing.min = Math.min(existing.min, sorted[i].distance)
      existing.max = Math.max(existing.max, max)
      existing.level = Math.min(existing.level, i)
    } else {
      ranges.set(pptr.m_PathID, { min: sorted[i].distance, max, level: i, center, group })
    }
  }
}

const CLASS_SCENEROOTS = 1660057539

/** Root Transforms of a scene file, keyed by their GameObject's name. */
export async function sceneRoots(file: AssetFile): Promise<Map<string, AssetObject>> {
  const roots = new Map<string, AssetObject>()
  const add = async (transformInfo: AssetObject) => {
    const transform = await file.readUntil(transformInfo, 'm_GameObject')
    const goInfo = file.getObject(transform.m_GameObject.m_PathID)
    if (goInfo) {
      const go = await file.readUntil(goInfo, 'm_Name')
      roots.set(go.m_Name, transformInfo)
    }
  }

  // Unity 2022.2+ scenes list their roots in a SceneRoots object, which saves reading every Transform.
  const listed = file.objectsOfClass(CLASS_SCENEROOTS).next()
  if (!listed.done) {
    const sceneRootsObject = await file.read(listed.value)
    for (const pptr of sceneRootsObject.m_Roots ?? []) {
      const info = pptr.m_FileID === 0 ? file.getObject(pptr.m_PathID) : undefined
      if (info) {
        await add(info)
      }
    }
    if (roots.size > 0) {
      return roots
    }
  }

  for (const info of file.objectsOfClass(CLASS_TRANSFORM)) {
    const transform = await file.readUntil(info, 'm_Father')
    if (transform.m_Father?.m_PathID === 0n) {
      await add(info)
    }
  }
  return roots
}
