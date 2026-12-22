import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { PrefabSet } from '../world/map-data'
import type { MaterialData } from '../../../rust-files/unity/material'
import type { MeshData } from '../../../rust-files/unity/mesh'
import type { ColliderData, RenderItem, TemplateData } from '../../../rust-files/unity/scene-extract'
import { type FrameBudget, WorkPriority } from './frame-budget'
import { createTexture, dropPixels, type GpuCaps, textureBytes } from '../../../rust-files/render/gpu-textures'
import { type MaterialEntry, MaterialFactory, type TerrainSharedUniforms } from '../../../rust-files/render/material-factory'
import type { PathResources } from './path-renderer'
import type { PendingContent, Placement, PropRenderer } from './prop-renderer'
import type { ShaderWarmup } from './shader-warmup'
import { mergedBytes, type MergeRequest } from '../../../rust-files/render/static-merge'
import type { TerrainField } from './terrain-field'

/** Prefabs placed at least this many times are instanced; rarer ones (monuments) are merged. */
const INSTANCE_THRESHOLD = 3
const CONCURRENCY = 6
/** With little of the memory budget left, fewer load at once: what is on its way isn't counted yet. */
const CONCURRENCY_TIGHT = 2
const TIGHT = 0.8
/** Over the memory budget, the farthest content goes until this much of it is in use. */
const TRIM_TO = 0.85
/** How far the reach shrinks at a time to get there. */
const TRIM_STEP = 0.95
/**
 * A chunk whose merged geometry alone takes this much of it goes first, and stays out: its textures take
 * about as much again, and everything else would have to go for it.
 */
const TOO_BIG = 0.4
/** Below this much of it, content farther away may load again... */
const GROW_BELOW = 0.7
/**
 * ...after this long (ms), twice as long each time memory runs out around the same place (m), so the same
 * content doesn't keep coming and going.
 */
const GROW_WAIT = 4000
const GROW_WAIT_MAX = 120_000
const SAME_PLACE = 60
/** Placements stream in square cells this big (a multiple of the prop renderer's static cell). */
const STREAM_CELL = 96
/** Content starts loading a little before it would come into view... */
const LOAD_MARGIN = 1.15
const LOAD_PAD = 30
/** ...and unloads well after it went out of view, so moving back and forth doesn't reload it. */
const UNLOAD_MARGIN = 1.5
const UNLOAD_PAD = 100
/** Off-screen content waits behind on-screen content as if it were this much farther away. */
const OFFSCREEN_WEIGHT = 2.5
const OFFSCREEN_PAD = 150
/** How often the load order is worked out again (ms): when the camera moves, while loading, after news. */
const PLAN_MOVED = 150
const PLAN_ACTIVE = 500
const PLAN_DIRTY = 250
/** Meshes nothing holds stay cached up to this many bytes, newest kept, for the next cells that use them. */
const IDLE_MESH_BYTES = 96 * 1024 * 1024
/**
 * Materials nothing uses are disposed (with their textures) only after this long (ms): after a jump,
 * the new area usually needs many of the same ones, which then don't have to be read and compiled again.
 */
const MATERIAL_GRACE = 5000

export interface LoadProgress {
  label: string
  done: number
  total: number
  missing: number
}

export interface MemoryUse {
  used: number
  budget: number
  /** Part of the draw distances that content loads in: 1 unless memory is short. */
  reach: number
}

const STREAM_LABEL = 'Loading nearby objects'
const IDENTITY = new THREE.Matrix4().elements

/** One prefab's content: its template, and the cells its placements fall in. */
interface StreamGroup {
  /** Prefab path, or null for a cell of a level scene (whose template is known up front). */
  path: string | null
  template: TemplateData | null
  instanced: boolean
  /** Farthest any item sits from the template origin, at unit scale (0 for level scene cells). */
  extent: number
  /** Bumped whenever something that changes the group's draw range becomes known. */
  version: number
  missing: boolean
  /** A chunk is fetching the group's template or first meshes; the others wait for what it learns. */
  busy: boolean
  chunks: Chunk[]
  /** Farness of its chunk nearest to the camera, as of the last plan. */
  nearest: number
}

/** The placements of one group within one stream cell: the unit content is loaded and unloaded in. */
interface Chunk {
  /** Owner id in the prop renderer. */
  id: number
  group: StreamGroup
  placements: Placement[]
  min: THREE.Vector3
  max: THREE.Vector3
  maxScale: number
  state: 'pending' | 'loading' | 'loaded' | 'gone'
  /** Its shaders are compiled. Until then it can't be unloaded: three.js never finishes compiling for a disposed material. */
  ready: boolean
  /** Bytes of its merged geometry, 0 for instanced chunks. */
  bytes: number
  /** Doesn't fit in the memory budget next to anything else. */
  tooBig: boolean
  /** In the pending list (pending or loading chunks). */
  listed: boolean
  /** Meshes and materials a loaded chunk holds on to. */
  meshKeys: string[]
  materialKeys: string[]
  range: number
  rangeVersion: number
  rangeSettings: number
}

function itemScale(item: RenderItem) {
  const m = item.matrix
  return Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]))
}

function templateExtent(template: TemplateData) {
  let extent = 0
  for (const item of template.items) {
    extent = Math.max(extent, Math.hypot(...item.lodCenter), Math.hypot(item.matrix[12], item.matrix[13], item.matrix[14]))
  }
  return extent
}

function meshBytes(mesh: MeshData) {
  let bytes = 0
  for (const array of [mesh.positions, mesh.normals, mesh.colors8, mesh.uv0, mesh.uv1, mesh.indices]) {
    bytes += array?.byteLength ?? 0
  }
  return bytes
}

const meshKeysOf = (template: TemplateData) => [...new Set(template.items.map((i) => i.mesh))]
/** Materials of the items that show (a visibilityMask): the other biomes' and coarser LODs' textures stay unread. */
const materialKeysOf = ({ items }: TemplateData, visible: Uint8Array) => {
  const shown = new Set<RenderItem>()
  visible.forEach((v, i) => v && shown.add(items[i % items.length]))
  return [...new Set([...shown].flatMap((i) => i.materials).filter((k): k is string => !!k))]
}

/**
 * Streams prefab content from the asset workers into the prop renderer as the camera comes near it,
 * and takes it out again once the camera is well past it.
 *
 * Loading runs in passes so the render thread never stalls: meshes decode in the geometry worker,
 * monuments merge in merge workers, objects enter the scene within a per-frame budget, stay hidden
 * until their shaders have compiled in the background, and then draw with placeholder textures.
 * Textures decode in their own worker and upload (budgeted, after any waiting geometry) to catch up. Placements are indexed per prefab and
 * cell; a cell loads once the camera is within the draw distance of the content in it (known once
 * its template and meshes are), on-screen cells first and nearest first. Meshes, materials and
 * textures are counted per loaded cell and freed when no loaded cell uses them.
 *
 * All of it stays under a memory budget. When it goes over, the content that matters least goes: what is
 * closest to the end of its own draw distance, so small or far things before big or near ones. Copies of
 * a repeated prefab share its meshes and textures, so they stay or go together, by the nearest one. The
 * reach shrinks to match, and grows back once there is memory to spare.
 */
export class PropLoader implements PathResources {
  private readonly meshes = new Map<string, Promise<MeshData | null>>()
  private readonly materialData = new Map<string, Promise<MaterialData | null>>()
  private readonly textures = new Map<string, Promise<THREE.Texture | null>>()
  private readonly templates = new Map<string, Promise<TemplateData | null>>()
  /** Mesh bounding radius at unit scale, -1 for meshes that failed to load. */
  private readonly meshRadius = new Map<string, number>()
  private readonly meshRefs = new Map<string, number>()
  /** Meshes nothing holds, oldest first, with their size. */
  private readonly idleMeshes = new Map<string, number>()
  private idleBytes = 0
  private readonly materialRefs = new Map<string, number>()
  /** Materials nothing uses, and since when. */
  private readonly unusedMaterials = new Map<string, number>()
  private readonly textureRefs = new Map<string, number>()
  /** Size of each texture on the GPU, or about to be. */
  private readonly textureSizes = new Map<string, number>()
  private textureTotal = 0
  private reach = 1
  /** Where the camera was when memory last ran out. */
  private readonly trimCamera = new THREE.Vector3(Infinity, 0, 0)
  private growWait = GROW_WAIT
  private growAt = 0
  /** Even what is right at the camera doesn't fit: nothing more loads until the camera moves. */
  private full = false
  readonly materials: MaterialFactory
  private cancelled = false
  progress: LoadProgress = { label: '', done: 0, total: 0, missing: 0 }

  private pending: Chunk[] = []
  private loaded: Chunk[] = []
  private queue: Chunk[] = []
  private cursor = 0
  private inFlight = 0
  private nextId = 1
  private settingsVersion = 0
  private planDirty = false
  private planTime = -Infinity
  private readonly planCamera = new THREE.Vector3(Infinity, 0, 0)
  private readonly camera = new THREE.Vector3()
  private readonly sphere = new THREE.Sphere()
  private idleWaiters: (() => void)[] = []
  /** A level scene's colliders, already in world space. */
  private levelColliders: ColliderData[] = []
  stats = { loaded: 0, unloaded: 0, materials: 0, textures: 0, meshes: 0 }

  constructor(
    private readonly client: AssetClient,
    private readonly props: PropRenderer,
    private readonly field: TerrainField,
    private readonly caps: GpuCaps,
    shared: TerrainSharedUniforms,
    private readonly textureSize: number,
    private readonly memoryBudget: number,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly budget: FrameBudget,
    private readonly warmup: ShaderWarmup,
    private readonly onProgress: (progress: LoadProgress) => void
  ) {
    this.materials = new MaterialFactory((key, linear) => this.texture(key, linear), shared, true, caps.maxTextures)
  }

  private get used() {
    return this.props.bytes + this.textureTotal + this.idleBytes
  }

  get memory(): MemoryUse {
    return { used: this.used, budget: this.memoryBudget, reach: this.reach }
  }

  private setTextureSize(cacheKey: string, bytes: number) {
    this.textureTotal += bytes - (this.textureSizes.get(cacheKey) ?? 0)
    if (bytes > 0) {
      this.textureSizes.set(cacheKey, bytes)
    } else {
      this.textureSizes.delete(cacheKey)
    }
  }

  /** Textures are counted per material that asked for them, and disposed when the last one is released. */
  texture(key: string, linear: boolean): Promise<THREE.Texture | null> {
    const cacheKey = `${key}|${linear ? 'l' : 's'}`
    this.textureRefs.set(cacheKey, (this.textureRefs.get(cacheKey) ?? 0) + 1)
    let pending = this.textures.get(cacheKey)
    if (!pending) {
      pending = this.client
        .texture(key, this.textureSize)
        .then((data) => {
          // Released again while it was being read: nobody is waiting for it.
          const texture = data && !this.cancelled && this.textureRefs.has(cacheKey) ? createTexture(data, this.caps, { linear }) : null
          if (!texture) {
            return null
          }
          this.setTextureSize(cacheKey, textureBytes(texture))
          if (this.used > this.memoryBudget && !this.full) {
            this.planDirty = true
          }
          // Uploaded within the frame budget, after any geometry waiting to go in, before it is used.
          return this.budget.schedule(WorkPriority.Texture, () => {
            if (!this.cancelled) {
              this.renderer.initTexture(texture)
              dropPixels(texture)
            }
            return texture
          })
        })
        .catch(() => null)
      this.textures.set(cacheKey, pending)
    }
    return pending
  }

  private releaseTexture(key: string, linear: boolean) {
    const cacheKey = `${key}|${linear ? 'l' : 's'}`
    const refs = (this.textureRefs.get(cacheKey) ?? 1) - 1
    if (refs > 0) {
      this.textureRefs.set(cacheKey, refs)
      return
    }
    this.textureRefs.delete(cacheKey)
    this.setTextureSize(cacheKey, 0)
    const pending = this.textures.get(cacheKey)
    this.textures.delete(cacheKey)
    pending?.then((t) => t?.dispose())
  }

  private mesh(key: string) {
    let pending = this.meshes.get(key)
    if (!pending) {
      pending = this.client.mesh(key).catch(() => null)
      this.meshes.set(key, pending)
    }
    return pending
  }

  private material(key: string) {
    let pending = this.materialData.get(key)
    if (!pending) {
      pending = this.client.material(key).catch(() => null)
      this.materialData.set(key, pending)
    }
    return pending
  }

  private prefab(path: string) {
    let pending = this.templates.get(path)
    if (!pending) {
      pending = this.client.prefab(path).catch(() => null)
      this.templates.set(path, pending)
    }
    return pending
  }

  /** Holds meshes (fetching what isn't cached) and learns their sizes. */
  private async acquireMeshes(keys: string[]) {
    for (const key of keys) {
      this.meshRefs.set(key, (this.meshRefs.get(key) ?? 0) + 1)
      const idle = this.idleMeshes.get(key)
      if (idle !== undefined) {
        this.idleMeshes.delete(key)
        this.idleBytes -= idle
      }
    }
    const list = await Promise.all(keys.map((k) => this.mesh(k)))
    const meshes = new Map<string, MeshData | null>()
    keys.forEach((key, i) => {
      const mesh = list[i]
      meshes.set(key, mesh)
      if (!this.meshRadius.has(key)) {
        this.meshRadius.set(key, mesh ? Math.max(0.05, Math.hypot(...mesh.boundsExtent)) : -1)
      }
    })
    return meshes
  }

  /** Meshes nothing holds move to the idle cache; the oldest drop out of it past its budget. */
  private releaseMeshes(keys: string[]) {
    for (const key of keys) {
      const refs = (this.meshRefs.get(key) ?? 1) - 1
      if (refs > 0) {
        this.meshRefs.set(key, refs)
        continue
      }
      this.meshRefs.delete(key)
      const pending = this.meshes.get(key)
      pending?.then((mesh) => {
        if (this.cancelled || this.meshRefs.has(key) || this.meshes.get(key) !== pending) {
          return
        }
        const previous = this.idleMeshes.get(key)
        if (previous !== undefined) {
          this.idleMeshes.delete(key)
          this.idleBytes -= previous
        }
        const bytes = mesh ? meshBytes(mesh) : 0
        this.idleMeshes.set(key, bytes)
        this.idleBytes += bytes
        this.dropIdleMeshes(this.reach < 1 ? 0 : IDLE_MESH_BYTES)
      })
    }
  }

  private dropIdleMeshes(limit: number) {
    for (const [oldest, size] of this.idleMeshes) {
      if (this.idleBytes <= limit) {
        break
      }
      this.idleMeshes.delete(oldest)
      this.idleBytes -= size
      this.meshes.delete(oldest)
    }
  }

  private async acquireMaterials(keys: string[]) {
    for (const key of keys) {
      this.materialRefs.set(key, (this.materialRefs.get(key) ?? 0) + 1)
      this.unusedMaterials.delete(key)
    }
    const list = await Promise.all(keys.map((k) => this.material(k)))
    // Building a material (its generated shader code) is main-thread work: within the frame budget.
    return this.budget.schedule(WorkPriority.Geometry, () => new Map<string, MaterialEntry | null>(keys.map((k, i) => [k, this.cancelled ? null : this.materials.get(k, list[i])])))
  }

  private releaseMaterials(keys: string[]) {
    const now = performance.now()
    for (const key of keys) {
      const refs = (this.materialRefs.get(key) ?? 1) - 1
      if (refs > 0) {
        this.materialRefs.set(key, refs)
        continue
      }
      this.materialRefs.delete(key)
      this.unusedMaterials.set(key, now)
    }
  }

  /** Disposes materials (and textures only they used) that stayed unused through the grace period. */
  private disposeUnusedMaterials(grace = MATERIAL_GRACE) {
    const now = performance.now()
    let disposed = false
    for (const [key, since] of this.unusedMaterials) {
      if (now - since < grace) {
        continue
      }
      this.unusedMaterials.delete(key)
      for (const [texture, linear] of this.materials.release(key)) {
        this.releaseTexture(texture, linear)
      }
      disposed = true
    }
    if (disposed) {
      this.updateStats()
    }
  }

  /** For content outside the prop streamer (roads, rails, grass): the same mesh / material caches and counts. */
  holdMeshes(keys: string[]) {
    return this.acquireMeshes(keys)
  }

  dropMeshes(keys: string[]) {
    if (!this.cancelled) {
      this.releaseMeshes(keys)
    }
  }

  async holdMaterials(keys: string[]) {
    const materials = await this.acquireMaterials(keys)
    this.updateStats()
    return materials
  }

  dropMaterials(keys: string[]) {
    if (!this.cancelled) {
      this.releaseMaterials(keys)
    }
  }

  /** Compiles the shaders these objects need in the background; draw them once it resolves. */
  prepare(objects: THREE.Object3D[]) {
    return this.warmup.prepare(objects)
  }

  private report(label: string) {
    this.progress.label = label
    this.onProgress({ ...this.progress })
  }

  /** A hand-built level scene: one template, already in world space, streamed per cell. */
  async loadLevel(name: string) {
    this.report(`Reading level scene "${name}"`)
    const template = await this.client.level(name)
    // The next plan replaces the label with the streaming progress, or clears it.
    this.planDirty = true
    if (!template || this.cancelled) {
      return !!template
    }
    this.levelColliders = template.colliders
    const cells = new Map<number, RenderItem[]>()
    for (const item of template.items) {
      // Biome variants share their BiomeVisuals' sample point, so they always land in the same cell.
      const at = item.biome !== 0 ? item.biomeCenter : item.lodCenter
      const key = cellKey(at[0], at[2])
      let list = cells.get(key)
      if (!list) {
        list = []
        cells.set(key, list)
      }
      list.push(item)
    }
    const point = new THREE.Vector3()
    for (const items of cells.values()) {
      const group = this.createGroup(null, false)
      group.template = { name: template.name, items, refs: [], colliders: [] }
      const chunk = this.createChunk(group)
      chunk.placements.push({ matrix: IDENTITY, biome: -1 })
      chunk.maxScale = 1
      for (const item of items) {
        point.fromArray(item.lodCenter)
        chunk.min.min(point)
        chunk.max.max(point)
      }
      this.list(chunk)
    }
    return true
  }

  /**
   * Colliders of the loaded prefabs within `radius` of (x, z) (Unity space), each with the placement
   * matrix that takes it to world space. Only loaded chunks count: the walker is always among them.
   */
  collisionSources(x: number, z: number, radius: number) {
    const out: { matrix: ArrayLike<number>; colliders: ColliderData[] }[] = []
    if (this.levelColliders.length > 0) {
      out.push({ matrix: IDENTITY, colliders: this.levelColliders })
    }
    for (const chunk of this.loaded) {
      const template = chunk.group.template
      if (!template || template.colliders.length === 0 || chunk.state !== 'loaded') {
        continue
      }
      const reach = radius + chunk.group.extent * Math.max(1, chunk.maxScale)
      if (x < chunk.min.x - reach || x > chunk.max.x + reach || z < chunk.min.z - reach || z > chunk.max.z + reach) {
        continue
      }
      for (const placement of chunk.placements) {
        const m = placement.matrix
        if (Math.hypot(m[12] - x, m[14] - z) <= reach) {
          out.push({ matrix: m, colliders: template.colliders })
        }
      }
    }
    return out
  }

  /** Chunks currently loaded: changes when content streams in or out. */
  get loadedCount() {
    return this.loaded.length
  }

  /** A collider mesh (not ref-counted: the collision world keeps its own cache). */
  collisionMesh(key: string) {
    return this.client.mesh(key).catch(() => null)
  }

  /** Placed prefabs (WorldData) or resources: indexed per prefab and cell, loaded as the camera nears them. */
  addPlacements(set: PrefabSet) {
    if (this.cancelled) {
      return
    }
    const counts = new Map<number, number>()
    for (let i = 0; i < set.count; i++) {
      counts.set(set.pathIndex[i], (counts.get(set.pathIndex[i]) ?? 0) + 1)
    }
    const groups = new Map<number, StreamGroup>()
    const chunks = new Map<number, Chunk>()
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (let i = 0; i < set.count; i++) {
      const pathIndex = set.pathIndex[i]
      const path = set.paths[pathIndex]
      if (!path) {
        continue
      }
      position.fromArray(set.positions, i * 3)
      rotation.fromArray(set.rotations, i * 4)
      scale.fromArray(set.scales, i * 3)
      matrix.compose(position, rotation, scale)
      let group = groups.get(pathIndex)
      if (!group) {
        group = this.createGroup(path, (counts.get(pathIndex) ?? 0) >= INSTANCE_THRESHOLD)
        groups.set(pathIndex, group)
      }
      const key = pathIndex * 4194304 + cellKey(position.x, position.z)
      let chunk = chunks.get(key)
      if (!chunk) {
        chunk = this.createChunk(group)
        chunks.set(key, chunk)
        this.list(chunk)
      }
      chunk.placements.push({ matrix: matrix.toArray(new Float32Array(16)), biome: this.field.dominantBiome(position.x, position.z) })
      chunk.min.min(position)
      chunk.max.max(position)
      chunk.maxScale = Math.max(chunk.maxScale, Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z))
    }
    this.planDirty = true
  }

  private createGroup(path: string | null, instanced: boolean): StreamGroup {
    return { path, template: null, instanced, extent: 0, version: 0, missing: false, busy: false, chunks: [], nearest: 0 }
  }

  private createChunk(group: StreamGroup): Chunk {
    const chunk: Chunk = {
      id: this.nextId++,
      group,
      placements: [],
      min: new THREE.Vector3(Infinity, Infinity, Infinity),
      max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
      maxScale: 0,
      state: 'pending',
      ready: false,
      bytes: 0,
      tooBig: false,
      listed: false,
      meshKeys: [],
      materialKeys: [],
      range: 0,
      rangeVersion: -1,
      rangeSettings: -1,
    }
    group.chunks.push(chunk)
    return chunk
  }

  private list(chunk: Chunk) {
    if (!chunk.listed) {
      chunk.listed = true
      this.pending.push(chunk)
    }
  }

  /** Draw distances changed (object detail / view distance): what is in range has to be worked out again. */
  invalidateRanges() {
    this.settingsVersion++
    this.planDirty = true
    this.reach = 1
    this.full = false
    this.trimCamera.x = Infinity
  }

  /** Resolves once nothing in range is left to load. */
  idle() {
    return new Promise<void>((resolve) => {
      if (this.cancelled) {
        resolve()
      } else {
        this.idleWaiters.push(resolve)
        this.planDirty = true
      }
    })
  }

  /** The farthest the chunk's content can be drawn from, as far as is known so far. */
  private chunkRange(chunk: Chunk) {
    const group = chunk.group
    if (chunk.rangeVersion === group.version && chunk.rangeSettings === this.settingsVersion) {
      return chunk.range
    }
    const limit = this.props.maxDistance
    let range = limit
    const template = group.template
    if (template) {
      range = 0
      for (const item of template.items) {
        const radius = this.meshRadius.get(item.mesh)
        if (radius === undefined) {
          // Size unknown until the mesh is read: its LOD / cull distance is the most it can be.
          range = Math.max(range, Math.min(item.lodMax, limit))
        } else if (radius >= 0) {
          range = Math.max(range, this.props.drawDistance(item, radius * itemScale(item) * chunk.maxScale))
        }
      }
      range += group.extent * chunk.maxScale
    }
    chunk.range = range
    chunk.rangeVersion = group.version
    chunk.rangeSettings = this.settingsVersion
    return range
  }

  private distanceTo(chunk: Chunk, camera: THREE.Vector3) {
    const dx = Math.max(chunk.min.x - camera.x, 0, camera.x - chunk.max.x)
    const dy = Math.max(chunk.min.y - camera.y, 0, camera.y - chunk.max.y)
    const dz = Math.max(chunk.min.z - camera.z, 0, camera.z - chunk.max.z)
    return Math.sqrt(dx * dx + dy * dy + dz * dz)
  }

  /** How far out the chunk is within the range it loads in: 0 at the camera, 1 where it starts to load. */
  private farness(chunk: Chunk, camera: THREE.Vector3) {
    const distance = this.distanceTo(chunk, camera) - LOAD_PAD
    return distance <= 0 ? 0 : distance / (this.chunkRange(chunk) * LOAD_MARGIN)
  }

  /** What the reach is held against: one more copy of a prefab that is loaded anyway costs next to nothing. */
  private cost(chunk: Chunk, camera: THREE.Vector3) {
    return chunk.group.instanced ? chunk.group.nearest : this.farness(chunk, camera)
  }

  private inRange(chunk: Chunk, camera: THREE.Vector3) {
    return this.farness(chunk, camera) <= 1 && this.cost(chunk, camera) <= this.reach
  }

  private findNearest(camera: THREE.Vector3) {
    for (const list of [this.pending, this.loaded]) {
      for (const chunk of list) {
        chunk.group.nearest = Infinity
      }
    }
    for (const list of [this.pending, this.loaded]) {
      for (const chunk of list) {
        chunk.group.nearest = Math.min(chunk.group.nearest, this.farness(chunk, camera))
      }
    }
  }

  /** Call every frame with the camera (Unity space) and its view frustum (Unity space). */
  update(camera: THREE.Vector3, frustum: THREE.Frustum) {
    if (this.cancelled) {
      return
    }
    this.camera.copy(camera)
    const now = performance.now()
    const since = now - this.planTime
    const moved = this.planCamera.distanceToSquared(camera) > 16
    const unused = this.unusedMaterials.size > 0 && since > PLAN_ACTIVE
    if ((this.planDirty && since > PLAN_DIRTY) || (moved && since > PLAN_MOVED) || ((this.inFlight > 0 || this.canGrow(now)) && since > PLAN_ACTIVE) || unused) {
      this.plan(camera, frustum, now)
    }
  }

  /** Unloads what the camera left far behind, then orders everything in range: on screen first, nearest first. */
  private plan(camera: THREE.Vector3, frustum: THREE.Frustum, now: number) {
    this.planDirty = false
    this.planTime = now
    this.planCamera.copy(camera)

    // Compact the pending list first, so chunks unloaded below are listed again exactly once.
    let write = 0
    for (const chunk of this.pending) {
      if (chunk.state === 'pending' || chunk.state === 'loading') {
        this.pending[write++] = chunk
      } else {
        chunk.listed = false
      }
    }
    this.pending.length = write
    this.findNearest(camera)
    this.unloadFar(camera)
    this.disposeUnusedMaterials()
    this.trim(camera, now)

    const candidates: { chunk: Chunk; priority: number }[] = []
    for (const chunk of this.pending) {
      if (this.full) {
        break
      }
      if (chunk.state !== 'pending') {
        continue
      }
      if (chunk.tooBig || !this.inRange(chunk, camera)) {
        continue
      }
      const d = this.distanceTo(chunk, camera)
      this.sphere.center.addVectors(chunk.min, chunk.max).multiplyScalar(0.5)
      this.sphere.radius = chunk.min.distanceTo(chunk.max) * 0.5 + chunk.group.extent * chunk.maxScale + 20
      const onScreen = frustum.intersectsSphere(this.sphere)
      candidates.push({ chunk, priority: onScreen ? d : d * OFFSCREEN_WEIGHT + OFFSCREEN_PAD })
    }
    candidates.sort((a, b) => a.priority - b.priority)
    // How far a prefab can be seen from is unknown until one of it was read, and most of the map turns
    // out to be out of range then. So only the first of each such prefab goes in.
    const unread = new Set<StreamGroup>()
    this.queue = []
    for (const { chunk } of candidates) {
      if (!chunk.group.template) {
        if (chunk.group.busy || unread.has(chunk.group)) {
          continue
        }
        unread.add(chunk.group)
      }
      this.queue.push(chunk)
    }
    this.cursor = 0
    this.pump()
    if (this.inFlight === 0 && this.cursor >= this.queue.length) {
      this.settle()
      this.grow(now)
    } else {
      this.progress.total = this.progress.done + this.inFlight + (this.queue.length - this.cursor)
      this.report(STREAM_LABEL)
    }
  }

  /** Takes out loaded chunks the camera is well past, and lets go of what they held. */
  private unloadFar(camera: THREE.Vector3) {
    const gone = new Set<Chunk>()
    for (const chunk of this.loaded) {
      if (chunk.ready && this.distanceTo(chunk, camera) > this.chunkRange(chunk) * UNLOAD_MARGIN + UNLOAD_PAD) {
        gone.add(chunk)
      }
    }
    this.unload(gone)
  }

  /** Over the memory budget: takes out what matters least, and stops loading anything like it. */
  private trim(camera: THREE.Vector3, now: number) {
    this.full = false
    if (this.used < this.memoryBudget) {
      return
    }
    this.dropIdleMeshes(0)
    this.disposeUnusedMaterials(0)
    this.growWait = camera.distanceTo(this.trimCamera) < SAME_PLACE ? Math.min(GROW_WAIT_MAX, this.growWait * 2) : GROW_WAIT
    this.growAt = now + this.growWait
    this.trimCamera.copy(camera)
    const target = this.memoryBudget * TRIM_TO
    const huge = this.loaded.filter((chunk) => chunk.ready && chunk.bytes > this.memoryBudget * TOO_BIG)
    for (const chunk of huge) {
      chunk.tooBig = true
    }
    this.unload(new Set(huge))
    this.disposeUnusedMaterials(0)
    const order = this.loaded
      .filter((chunk) => chunk.ready)
      .map((chunk) => ({ chunk, cost: this.cost(chunk, camera) }))
      .filter((entry) => entry.cost > 0)
      .sort((a, b) => b.cost - a.cost)
    // Meshes and textures are shared, so what a chunk frees only shows once it is out.
    let i = 0
    while (i < order.length && this.used > target) {
      const { cost } = order[i]
      const gone = new Set<Chunk>()
      // A few at a time, and all copies of a prefab at once.
      while (i < order.length && order[i].cost >= cost * TRIM_STEP) {
        gone.add(order[i++].chunk)
      }
      this.unload(gone)
      this.disposeUnusedMaterials(0)
      // Just short of what was taken out, so it doesn't come straight back.
      this.reach = Math.min(this.reach, cost * TRIM_STEP * 0.999)
    }
    this.full = this.used >= this.memoryBudget
  }

  private canGrow(now: number) {
    return this.reach < 1 && this.inFlight === 0 && now >= this.growAt && this.used < this.memoryBudget * GROW_BELOW
  }

  /** Memory to spare again: lets content load from a little farther away, a step per plan. */
  private grow(now: number) {
    if (this.canGrow(now)) {
      this.reach = Math.min(1, Math.max(this.reach * 1.15, this.reach + 0.02))
      this.planDirty = true
    }
  }

  private unload(gone: Set<Chunk>) {
    let write = 0
    for (const chunk of this.loaded) {
      if (chunk.state === 'loaded' && !gone.has(chunk)) {
        this.loaded[write++] = chunk
      }
    }
    this.loaded.length = write
    if (gone.size === 0) {
      return
    }
    this.props.removeOwners(new Set([...gone].map((chunk) => chunk.id)))
    for (const chunk of gone) {
      this.releaseMaterials(chunk.materialKeys)
      this.releaseMeshes(chunk.meshKeys)
      chunk.materialKeys = []
      chunk.meshKeys = []
      chunk.state = 'pending'
      chunk.ready = false
      this.list(chunk)
    }
    this.stats.unloaded += gone.size
    this.updateStats()
  }

  /** Nothing in range left: wake whoever waits for that, and start the next round's count from zero. */
  private settle() {
    if (this.progress.label) {
      this.progress.done = 0
      this.progress.total = 0
      this.report('')
    }
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiters) {
      resolve()
    }
  }

  private next(): Chunk | null {
    while (this.cursor < this.queue.length) {
      const chunk = this.queue[this.cursor++]
      // Chunks of a group whose size is still being found out wait for the next plan, which knows it.
      if (chunk.state === 'pending' && !chunk.group.busy) {
        return chunk
      }
    }
    return null
  }

  private pump() {
    while (this.inFlight < (this.used > this.memoryBudget * TIGHT ? CONCURRENCY_TIGHT : CONCURRENCY) && !this.cancelled) {
      if (this.used >= this.memoryBudget) {
        // The next plan makes room, or finds that there is none to make.
        this.planDirty ||= !this.full
        break
      }
      const chunk = this.next()
      if (!chunk) {
        break
      }
      this.inFlight++
      chunk.state = 'loading'
      this.load(chunk)
        .catch(() => {
          chunk.state = 'gone'
          this.progress.missing++
        })
        .finally(() => {
          this.inFlight--
          if (this.cancelled) {
            return
          }
          this.progress.done++
          this.pump()
          if (this.inFlight === 0 && this.cursor >= this.queue.length) {
            // Out of work for now; the next plan either finds more or settles.
            this.planDirty = true
            this.planTime = -Infinity
          } else {
            this.report(STREAM_LABEL)
          }
        })
    }
  }

  private async load(chunk: Chunk) {
    const group = chunk.group
    if (!group.template) {
      group.busy = true
      try {
        const template = await this.prefab(group.path!)
        if (!template || template.items.length === 0) {
          group.missing = true
          if (!template) {
            this.progress.missing++
          }
          for (const c of group.chunks) {
            c.state = 'gone'
          }
          return
        }
        group.template = template
        group.extent = templateExtent(template)
      } finally {
        group.busy = false
        group.version++
        this.planDirty = true
      }
    }
    if (this.cancelled) {
      return
    }
    // What is known of its size may already put it out of range.
    if (!this.inRange(chunk, this.camera)) {
      chunk.state = 'pending'
      return
    }
    const template = group.template
    const meshKeys = meshKeysOf(template)
    const visible = this.props.visibilityMask(template, chunk.placements)
    const materialKeys = materialKeysOf(template, visible)
    const learning = meshKeys.some((k) => !this.meshRadius.has(k))
    if (learning) {
      group.busy = true
    }
    let content: PendingContent | null
    if (group.instanced) {
      let meshes: Map<string, MeshData | null>
      try {
        meshes = await this.acquireMeshes(meshKeys)
      } finally {
        this.learned(group, learning)
      }
      if (this.cancelled || !this.inRange(chunk, this.camera)) {
        this.releaseMeshes(meshKeys)
        chunk.state = 'pending'
        return
      }
      let materials: Map<string, MaterialEntry | null>
      try {
        materials = await this.acquireMaterials(materialKeys)
      } catch (ex) {
        this.releaseMeshes(meshKeys)
        throw ex
      }
      if (this.cancelled || !this.inRange(chunk, this.camera)) {
        this.releaseMeshes(meshKeys)
        this.releaseMaterials(materialKeys)
        chunk.state = 'pending'
        return
      }
      chunk.meshKeys = meshKeys
      content = await this.budget.schedule(WorkPriority.Geometry, () => this.commit(chunk, materialKeys, () => this.props.addInstanced(template, meshes, materials, chunk.placements, chunk.id)))
    } else {
      // Merged content: decoded and baked in the merge worker by mesh key, so its meshes never
      // pass through the render thread; only the finished buffers come back.
      const materials = await this.acquireMaterials(materialKeys)
      if (this.cancelled || !this.inRange(chunk, this.camera)) {
        this.releaseMaterials(materialKeys)
        this.learned(group, learning)
        chunk.state = 'pending'
        return
      }
      let result
      try {
        result = await this.client.merge(this.mergeRequest(template, meshKeys, materials, chunk.placements, visible))
        meshKeys.forEach((key, i) => {
          if (!this.meshRadius.has(key)) {
            this.meshRadius.set(key, result!.radii[i])
          }
        })
      } catch (ex) {
        this.releaseMaterials(materialKeys)
        throw ex
      } finally {
        this.learned(group, learning)
      }
      if (this.cancelled) {
        this.releaseMaterials(materialKeys)
        return
      }
      const groups = result.groups
      chunk.bytes = mergedBytes(groups)
      content = await this.budget.schedule(WorkPriority.Geometry, () => this.commit(chunk, materialKeys, () => this.props.addMerged(template, groups, materials, chunk.placements, chunk.id)))
    }
    if (!content) {
      return
    }
    // Hidden until its programs are compiled; the textures it samples catch up on their own.
    await this.warmup.prepare(content.objects)
    chunk.ready = true
    content.reveal()
    // Now that it can be taken out, the next plan may find room.
    this.planDirty ||= this.used > this.memoryBudget
  }

  /** Mesh sizes became known: what is in range has to be worked out again. */
  private learned(group: StreamGroup, learning: boolean) {
    if (learning) {
      group.busy = false
      group.version++
      this.planDirty = true
    }
  }

  /** Puts a chunk's content into the scene (within the frame budget), or lets go of it if loading was cancelled meanwhile. */
  private commit(chunk: Chunk, materialKeys: string[], add: () => PendingContent): PendingContent | null {
    if (this.cancelled) {
      return null
    }
    const content = add()
    chunk.materialKeys = materialKeys
    chunk.state = 'loaded'
    this.loaded.push(chunk)
    this.stats.loaded++
    this.updateStats()
    return content
  }

  private mergeRequest(template: TemplateData, meshKeys: string[], materials: Map<string, MaterialEntry | null>, placements: Placement[], visible: Uint8Array): MergeRequest {
    const meshIndex = new Map(meshKeys.map((k, i) => [k, i]))
    const matrices = new Float32Array(placements.length * 16)
    placements.forEach((p, i) => matrices.set(p.matrix, i * 16))
    return {
      items: template.items.map((item) => ({
        mesh: meshIndex.get(item.mesh) ?? -1,
        matrix: item.matrix,
        lodCenter: item.lodCenter,
        lodMin: item.lodMin,
        lodMax: item.lodMax,
        castShadows: item.castShadows,
        materials: item.materials,
        hlodMax: item.hlodMax,
        hlodCenter: item.hlodCenter,
      })),
      meshKeys,
      placements: matrices,
      visible,
      materials: [...materials].filter(([, entry]) => !!entry).map(([key]) => key),
    }
  }

  private updateStats() {
    this.stats.materials = this.materialRefs.size + this.unusedMaterials.size
    this.stats.textures = this.textureRefs.size
    this.stats.meshes = this.meshes.size
  }

  dispose() {
    this.cancelled = true
    this.settle()
    this.pending = []
    this.loaded = []
    this.queue = []
    this.materials.dispose()
    for (const pending of this.textures.values()) {
      pending.then((t) => t?.dispose())
    }
    this.textures.clear()
    this.textureRefs.clear()
    this.textureSizes.clear()
    this.textureTotal = 0
    this.meshes.clear()
    this.meshRefs.clear()
    this.idleMeshes.clear()
    this.materialRefs.clear()
    this.unusedMaterials.clear()
    this.materialData.clear()
    this.templates.clear()
  }
}

function cellKey(x: number, z: number) {
  const cx = Math.floor(x / STREAM_CELL) + 1024
  const cz = Math.floor(z / STREAM_CELL) + 1024
  return cx * 2048 + cz
}
