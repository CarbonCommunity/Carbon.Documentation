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
import { createLodState, indexLods, isStandIn, lodBand, type LodState, TIER_STANDIN, TIERS } from './prop-lod'
import { EnvironmentVolumes, placeVolume } from './environment-volumes'
import { LocalLights } from './local-lights'
import { BURIED_RANGE, type Owner, type PendingContent, type Placement, type PropRenderer } from './prop-renderer'
import type { ShaderWarmup } from './shader-warmup'
import { mergedBytes, type MergeRequest, STATIC_CELL, staticCellKey } from '../../../rust-files/render/static-merge'
import type { TerrainField } from './terrain-field'

/** How long to wait before reading again what could not be read (ms). */
const READ_WAITS = [300, 1500]
/** Prefabs placed at least this many times are instanced; rarer ones (monuments) are merged. */
const INSTANCE_THRESHOLD = 3
/** ...except big ones, which would take thousands of draws of a few instances each: only from this many on. */
const BIG_PREFAB = 60
const BIG_THRESHOLD = 30
const CONCURRENCY = 6
/** With room in the memory more load at once, one for this many bytes: what is on its way isn't counted yet. */
const ROOM_FOR_ONE = 64 * 1024 * 1024
const CONCURRENCY_MOST = 48
/** More of what is loaded already has nothing to read, so many go in at a time. */
const COPIES = 96
/** With little of the memory budget left, fewer load at once: what is on its way isn't counted yet. */
const CONCURRENCY_TIGHT = 2
const TIGHT = 0.8
/** Over the memory budget, the farthest content goes until this much of it is in use. */
const TRIM_TO = 0.8
/** How far the reach shrinks at a time to get there. */
const TRIM_STEP = 0.95
/**
 * A chunk whose merged geometry alone takes this much of it goes first, and stays out: its textures take
 * about as much again, and everything else would have to go for it.
 */
const TOO_BIG = 0.4
/** Below this much of it, content farther away may load again. Above TRIM_TO, or it never would after a trim... */
const GROW_BELOW = 0.87
/**
 * ...after this long (ms), twice as long each time memory runs out around the same place (m), so the same
 * content doesn't keep coming and going.
 */
const GROW_WAIT = 4000
const GROW_WAIT_MAX = 120_000
const SAME_PLACE = 60
/** With this much of the budget in use, textures only seen from afar are kept smaller: they are most of it. */
const SHARP_BELOW = 0.4
/** Up to here (m) textures are full size, up to the second half that, beyond it a quarter, but never under the least (px). */
const TEXTURE_NEAR = 90
const TEXTURE_MIDDLE = 280
const TEXTURE_LEAST = 256
/** From this tier on content is coarse. Up to this far (m) it counts as nearer than it is when memory is short. */
const COARSE_TIER = 2
const COARSE_KEPT = 600
const COARSE_WEIGHT = 0.25
/** Textures changing size at a time. */
const RESIZES = 6
/** Placements stream in square cells this big (a multiple of the prop renderer's static cell). */
const STREAM_CELL = 96
/** Prefabs placed this close may reach the walker: they are read whatever the reach, and waited for. */
const SOLID_REACH = 300
/** Content starts loading a little before it would come into view... */
const LOAD_MARGIN = 1.15
const LOAD_PAD = 30
/** ...and unloads well after it went out of view, so moving back and forth doesn't reload it. */
const UNLOAD_MARGIN = 1.5
const UNLOAD_PAD = 100
/** With less than this part of the memory in use it stays anyway: coming back is free then. */
const KEEP_BELOW = 0.7
/** Off-screen content waits behind on-screen content as if it were this much farther away. */
const OFFSCREEN_WEIGHT = 2.5
const OFFSCREEN_PAD = 150
/** Close-up detail waits for coarser content as if it were this much farther away, so everything is there first. */
const TIER_PAD = [250, 100, 0, 0]
/** Placements worked into cells at a time. */
const PLACE_STEP = 1500
/** How often the load order is worked out again (ms): when the camera moves, while loading, after news. */
const PLAN_MOVED = 150
const PLAN_ACTIVE = 500
const PLAN_DIRTY = 250
const PLAN_STEP = 12
/** Turning a prefab into chunks gets this long at a time (ms). */
const EXPAND_TIME = 2
/** Chunks looked at between checks of the time, and the most a frame spends on it (ms), less while the camera moves. */
const PLAN_BATCH = 256
const PLAN_TIME = 1.2
const PLAN_TIME_MOVING = 0.6
/** Content is loaded for where the camera is going to be: this much later (s), but no farther ahead than this (m). */
const AHEAD_TIME = 1.5
const AHEAD_MOST = 220
/** How fast the speed that goes by follows the camera's own (1/s). */
const AHEAD_EASE = 5
/** Chunks and materials that go at a time, as long as memory isn't short. */
const UNLOAD_MOST = 40
const DISPOSE_MOST = 12
/** How often textures are looked through for ones of the wrong size (ms). */
const RESIZE_TIME = 700
/** News of the loading reaches the page at most this often (ms): every piece of it would lay the page out again. */
const REPORT_TIME = 150
/** With its parts' middles this far under the ground, a chunk not loaded yet is taken to be under it. */
const BURIED_DEPTH = 9
/** Meshes nothing holds stay cached up to this many bytes, newest kept, for the next cells that use them. */
const IDLE_MESH_BYTES = 96 * 1024 * 1024
/**
 * Materials nothing uses are disposed (with their textures) only after this long (ms): after a jump,
 * the new area usually needs many of the same ones, which then don't have to be read and compiled again.
 */
const MATERIAL_GRACE = 5000

/** What was replaced goes after this long (ms), even when the new content isn't there yet. */
const REPLACE_TIME = 4000
/** Times a prefab that couldn't be read gets its turn again before it counts as having nothing to draw. */
const READ_TURNS = 6
/** Nobody waits longer than this for a prefab to get its materials (ms). */
const TEXTURED_TIME = 20_000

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

/** One prefab's content: its template, and where it is placed. */
interface StreamGroup {
  /** Prefab path, or null for a level scene (whose template is known up front). */
  path: string | null
  template: TemplateData | null
  instanced: boolean
  missing: boolean
  /** Bumped whenever something that changes its chunks' draw range becomes known. */
  version: number
  /** Its template is being read. */
  busy: boolean
  /** Its placements per cell, before the template is known. */
  seeds: Chunk[]
  /** Tiers one chunk of which was loaded: more of the same only takes placing. */
  seen: boolean[]
  /** How many of its chunks were loaded, and how many of those turned out to be under the ground. */
  known: number
  buried: number
  /** Farness of its chunk nearest to the camera, per tier, as of the last plan. */
  nearest: number[]
  /** Its chunks by the cell their placements are in, for when those change. */
  homes: Map<number, Chunk[]>
  /** Whether it is instanced was settled. */
  isSettled: boolean
}

/**
 * The unit content is loaded and unloaded in: one tier (see prop-lod.ts) of what one group has in one
 * stream cell. Before the group's template is known, a seed: the placements in that cell.
 */
interface Chunk {
  /** Owner id in the prop renderer. */
  id: number
  group: StreamGroup
  /** The items of its tier, null for a seed. */
  template: TemplateData | null
  tier: number
  lod: LodState
  placements: Placement[]
  /** Merged chunks: lowest and highest LOD centre per static cell, the same for every tier. */
  cells?: Map<number, [number, number]>
  min: THREE.Vector3
  max: THREE.Vector3
  /** How far content can sit outside min..max. */
  extent: number
  maxScale: number
  state: 'pending' | 'loading' | 'loaded' | 'gone'
  /** Its shaders are compiled. Until then it can't be unloaded: three.js never finishes compiling for a disposed material. */
  ready: boolean
  /** Bytes of its merged geometry, 0 for instanced chunks. */
  bytes: number
  /** Doesn't fit in the memory budget next to anything else. */
  tooBig: boolean
  /** Merged chunks: the box its parts' LOD centres are in, as wide as its cell. */
  area?: number[]
  /** All of it is under the ground, so it only matters close by. Known once it was loaded, null before. */
  isBuried: boolean | null
  /** In the pending list (pending or loading chunks). */
  listed: boolean
  /** Meshes and materials a loaded chunk holds on to. */
  meshKeys: string[]
  materialKeys: string[]
  range: number
  rangeVersion: number
  rangeSettings: number
  /** Until the camera has travelled this far it can't come into range (see `travelled`). */
  sleepsUntil: number
  home: number
  /** What it is a part of, once the prefab was read. */
  from: Chunk | null
  /** Something else took its place: it goes as soon as it can. */
  isDropped: boolean
}

/** Placed prefabs with colliders. */
interface Solid {
  seed: Chunk
  template: TemplateData
  placements: Placement[]
  min: THREE.Vector3
  max: THREE.Vector3
  extent: number
}

function itemScale(item: RenderItem) {
  const m = item.matrix
  return Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]))
}

const extents = new WeakMap<TemplateData, number>()

function templateExtent(template: TemplateData) {
  const known = extents.get(template)
  if (known !== undefined) return known
  let extent = 0
  for (const item of template.items) {
    extent = Math.max(extent, Math.hypot(...item.lodCenter), Math.hypot(item.matrix[12], item.matrix[13], item.matrix[14]))
  }
  extents.set(template, extent)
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
/** Materials of the items that show (a visibilityMask): the other biomes' textures stay unread. */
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
  /** What each loaded texture was read at (px), and how large it turned out: smaller means there is no more of it. */
  private readonly textureLevels = new Map<string, { asked: number; size: number }>()
  /** How far away materials are, as of the last plan. Roads and grass hold theirs at any distance. */
  private materialDistance = new Map<string, number>()
  private readonly heldMaterials = new Map<string, number>()
  private resizing = 0
  private resizes: { id: string; key: string; linear: boolean; size: number; order: number }[] = []
  /** How far away the material being made is. */
  private makingAt = 0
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
  /** Copies of what is loaded: they go in beside the queue, as they have nothing to wait for. */
  private copies: Chunk[] = []
  private copyCursor = 0
  private inFlight = 0
  /** How many of those are copies of what was loaded before. */
  private copying = 0
  private nextId = 1
  private settingsVersion = 0
  private planDirty = false
  /** A plan being worked out, a little every frame. */
  private planning: Generator<void, void> | null = null
  private planTime = -Infinity
  private readonly planCamera = new THREE.Vector3(Infinity, 0, 0)
  private readonly camera = new THREE.Vector3()
  /** Where the camera is about to be, which is where it is while it stands still. */
  private readonly ahead = new THREE.Vector3()
  private readonly speed = new THREE.Vector3()
  private readonly step = new THREE.Vector3()
  /** How far the camera has moved in all (m). */
  private travelled = 0
  private updated = 0
  private resized = -Infinity
  private reported = -Infinity
  private readonly sphere = new THREE.Sphere()
  private idleWaiters: (() => void)[] = []
  /** A level scene's colliders, already in world space. */
  private levelColliders: ColliderData[] = []
  private solids: Solid[] = []
  /** Placements of prefabs that weren't read yet. */
  private unread: Chunk[] = []
  /** Every placement of the map is known. */
  isListed = false
  /** Where less of the sky's light comes in, of all prefabs read so far. */
  readonly volumes = new EnvironmentVolumes()
  readonly lights = new LocalLights()
  stats = { loaded: 0, unloaded: 0, materials: 0, textures: 0, meshes: 0 }

  constructor(
    private readonly client: AssetClient,
    private readonly props: PropRenderer,
    private readonly field: TerrainField,
    private readonly caps: GpuCaps,
    shared: TerrainSharedUniforms,
    private textureSize: number,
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
      const asked = this.used > this.memoryBudget * SHARP_BELOW ? this.sizeAt(this.makingAt) : this.textureSize
      pending = this.readTexture(key, asked)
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
              if (this.textureRefs.has(cacheKey)) {
                this.textureLevels.set(cacheKey, { asked, size: Math.max(data!.width, data!.height) })
              }
            }
            return texture
          })
        })
        .catch(() => null)
      this.textures.set(cacheKey, pending)
    }
    return pending
  }

  /** What is loaded stays: its textures are read again one by one, nearest first. */
  changeTextureSize(size: number) {
    if (size !== this.textureSize) {
      this.textureSize = size
      this.resizes = []
      this.planDirty = true
    }
  }

  /** How large a texture has to be at a distance. */
  private sizeAt(distance: number) {
    const part = distance < TEXTURE_NEAR ? 1 : distance < TEXTURE_MIDDLE ? 2 : 4
    return Math.max(Math.min(TEXTURE_LEAST, this.textureSize), this.textureSize / part)
  }

  /** Reads textures again at the size their distance asks for: nearest first while there is room, else those that are too large. */
  private resizeTextures() {
    this.resizes = []
    if (this.used < this.memoryBudget * SHARP_BELOW && ![...this.textureLevels.values()].some((x) => x.asked !== this.textureSize)) {
      return
    }
    const distances = new Map<string, { key: string; linear: boolean; distance: number }>()
    for (const material of this.materials.keys()) {
      const distance = this.heldMaterials.has(material) ? 0 : (this.materialDistance.get(material) ?? Infinity)
      for (const [key, linear] of this.materials.texturesOf(material)) {
        const id = `${key}|${linear ? 'l' : 's'}`
        const known = distances.get(id)
        if (!known || known.distance > distance) {
          distances.set(id, { key, linear, distance })
        }
      }
    }
    const isRoomy = this.used < this.memoryBudget * GROW_BELOW
    const isSpare = this.used < this.memoryBudget * SHARP_BELOW
    const jobs = this.resizes
    for (const [id, { key, linear, distance }] of distances) {
      const level = this.textureLevels.get(id)
      // What nothing in the scene uses is on its way in or out.
      if (!level || distance === Infinity) {
        continue
      }
      const size = isSpare ? this.textureSize : this.sizeAt(distance)
      if (size > level.asked && level.size >= level.asked && isRoomy) {
        jobs.push({ id, key, linear, size, order: distance })
      } else if (level.size > size && level.asked > size) {
        // A little farther than where it would grow, so it doesn't go back and forth.
        if (isSpare || level.size > this.sizeAt(distance * 0.8)) {
          jobs.push({ id, key, linear, size, order: 1e5 - distance })
        }
      } else if (level.asked > size && level.size <= size) {
        // There is no more of it than this anyway.
        level.asked = size
      }
    }
    jobs.sort((a, b) => b.order - a.order)
    this.pumpResizes()
  }

  /** Keeps a few going; the next plan lists them anew. */
  private pumpResizes() {
    while (this.resizing < RESIZES && this.resizes.length > 0 && !this.cancelled) {
      const job = this.resizes.pop()!
      if (job.size > (this.textureLevels.get(job.id)?.asked ?? Infinity) && this.used >= this.memoryBudget * GROW_BELOW) {
        continue
      }
      this.resizing++
      this.resizeTexture(job.id, job.key, job.linear, job.size)
        .catch(() => {})
        .finally(() => {
          this.resizing--
          this.planDirty = true
          this.pumpResizes()
        })
    }
  }

  private async resizeTexture(cacheKey: string, key: string, linear: boolean, size: number) {
    const before = this.textures.get(cacheKey)
    const level = this.textureLevels.get(cacheKey)
    if (!before || !level) {
      return
    }
    // Out of the list meanwhile, so it isn't picked twice.
    this.textureLevels.delete(cacheKey)
    const isCurrent = () => !this.cancelled && this.textures.get(cacheKey) === before
    const old = await before
    const data = await this.client.texture(key, size).catch(() => null)
    const texture = data && isCurrent() ? createTexture(data, this.caps, { linear }) : null
    if (!texture || !old) {
      if (isCurrent()) {
        this.textureLevels.set(cacheKey, { asked: size, size: level.size > size ? size : level.size })
      }
      return
    }
    await this.budget.schedule(WorkPriority.Texture, () => {
      if (!isCurrent()) {
        return
      }
      const bytes = textureBytes(texture)
      this.renderer.initTexture(texture)
      dropPixels(texture)
      this.textures.set(cacheKey, Promise.resolve(texture))
      this.setTextureSize(cacheKey, bytes)
      this.textureLevels.set(cacheKey, { asked: size, size: Math.max(data!.width, data!.height) })
      this.materials.replaceTexture(key, linear, texture)
      // A material made in this same frame may still be about to take the old one.
      setTimeout(() => {
        if (!this.cancelled) {
          this.materials.replaceTexture(key, linear, texture)
        }
        old.dispose()
      })
    })
  }

  /** At the size asked for, or else at whatever size can be read: without it, everything that shares it stays blank. */
  private async readTexture(key: string, asked: number) {
    for (const size of new Set([asked, 512, 256, 2048])) {
      const data = await this.read(() => this.client.texture(key, size)).catch(() => null)
      if (data || this.cancelled) {
        return data
      }
    }
    return null
  }

  /** Reads can fail for a moment, like while Steam or the game has hold of a file, so they get more than one chance. */
  private async read<T>(request: () => Promise<T>): Promise<T> {
    for (const wait of READ_WAITS) {
      try {
        return await request()
      } catch (ex) {
        if (this.cancelled) {
          throw ex
        }
        await new Promise((resolve) => setTimeout(resolve, wait))
      }
    }
    return request()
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
    this.textureLevels.delete(cacheKey)
    pending?.then((t) => t?.dispose())
  }

  private mesh(key: string) {
    let pending = this.meshes.get(key)
    if (!pending) {
      pending = this.read(() => this.client.mesh(key)).catch(() => null)
      this.meshes.set(key, pending)
    }
    return pending
  }

  private material(key: string) {
    let pending = this.materialData.get(key)
    if (!pending) {
      pending = this.read(() => this.client.material(key)).catch(() => null)
      this.materialData.set(key, pending)
    }
    return pending
  }

  /** Prefabs that couldn't be read, and how often that was tried. */
  private readonly failed = new Map<string, number>()

  private prefab(path: string) {
    let pending = this.templates.get(path)
    if (!pending) {
      pending = this.read(() => this.client.prefab(path))
        .then((x) => x && { ...x, items: [...x.items, ...x.shadows] })
        .catch(() => {
          // Not for good: whatever was in the way may be gone the next time.
          this.templates.delete(path)
          this.failed.set(path, (this.failed.get(path) ?? 0) + 1)
          return null
        })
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

  private async acquireMaterials(keys: string[], distance = 0) {
    for (const key of keys) {
      this.materialRefs.set(key, (this.materialRefs.get(key) ?? 0) + 1)
      this.unusedMaterials.delete(key)
    }
    const list = await Promise.all(keys.map((k) => this.material(k)))
    // Building a material (its generated shader code) is main-thread work: within the frame budget.
    return this.budget.schedule(WorkPriority.Geometry, () => {
      this.makingAt = distance
      return new Map<string, MaterialEntry | null>(keys.map((k, i) => [k, this.cancelled ? null : this.materials.get(k, list[i])]))
    })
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
  private disposeUnusedMaterials(grace = MATERIAL_GRACE, most = Infinity) {
    const now = performance.now()
    let disposed = false
    for (const [key, since] of this.unusedMaterials) {
      if (now - since < grace) {
        continue
      }
      if (most-- <= 0) {
        break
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

  /** A material that was made from others and isn't in the files, like someone's skin. Call before holding it. */
  knowMaterial(key: string, data: MaterialData) {
    if (!this.materialData.has(key)) {
      this.materialData.set(key, Promise.resolve(data))
    }
  }

  async holdMaterials(keys: string[]) {
    for (const key of keys) {
      this.heldMaterials.set(key, (this.heldMaterials.get(key) ?? 0) + 1)
    }
    const materials = await this.acquireMaterials(keys)
    this.updateStats()
    return materials
  }

  dropMaterials(keys: string[]) {
    for (const key of keys) {
      const held = (this.heldMaterials.get(key) ?? 1) - 1
      if (held > 0) {
        this.heldMaterials.set(key, held)
      } else {
        this.heldMaterials.delete(key)
      }
    }
    if (!this.cancelled) {
      this.releaseMaterials(keys)
    }
  }

  /** Compiles the shaders these objects need in the background; draw them once it resolves. */
  prepare(objects: THREE.Object3D[]) {
    return this.warmup.prepare(objects)
  }

  private report(label: string) {
    const now = performance.now()
    if (label === this.progress.label && now - this.reported < REPORT_TIME) return
    this.reported = now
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
    const group = this.createGroup(null)
    const seed = this.createChunk(group)
    seed.placements.push({ matrix: IDENTITY, biome: -1 })
    seed.maxScale = 1
    seed.min.set(0, 0, 0)
    seed.max.set(0, 0, 0)
    group.seeds.push(seed)
    await this.runExpand(group, { ...template, colliders: [] })
    return true
  }

  /**
   * Colliders of the prefabs read so far within `radius` of (x, z) (Unity space), each with the placement
   * matrix that takes it to world space.
   */
  collisionSources(x: number, z: number, radius: number) {
    const out: { matrix: ArrayLike<number>; colliders: ColliderData[] }[] = []
    if (this.levelColliders.length > 0) {
      out.push({ matrix: IDENTITY, colliders: this.levelColliders })
    }
    for (const solid of this.solids) {
      const reach = radius + solid.extent
      if (x < solid.min.x - reach || x > solid.max.x + reach || z < solid.min.z - reach || z > solid.max.z + reach) {
        continue
      }
      for (const placement of solid.placements) {
        const m = placement.matrix
        if (Math.hypot(m[12] - x, m[14] - z) <= reach) {
          out.push({ matrix: m, colliders: solid.template.colliders })
        }
      }
    }
    return out
  }

  /** Whether everything that may be solid around (x, z) was read, or won't be. */
  isSettledAt(x: number, z: number) {
    if (!this.isListed) {
      return false
    }
    this.unread = this.unread.filter((seed) => seed.state !== 'gone')
    return !this.unread.some((seed) => !seed.tooBig && this.isWithin(seed, x, z, SOLID_REACH))
  }

  private isWithin({ min, max }: Chunk, x: number, z: number, reach: number) {
    return x > min.x - reach && x < max.x + reach && z > min.z - reach && z < max.z + reach
  }

  /** Something is being read or put in. */
  get isLoading() {
    return this.inFlight > 0
  }

  /** Chunks currently loaded: changes when content streams in or out. */
  get loadedCount() {
    return this.loaded.length
  }

  /** A collider mesh (not ref-counted: the collision world keeps its own cache). */
  collisionMesh(key: string) {
    return this.read(() => this.client.mesh(key)).catch(() => null)
  }

  /**
   * Placed prefabs (WorldData) or resources: indexed per prefab and cell, loaded as the camera nears them.
   * There can be hundreds of thousands, so they go in a few at a time.
   */
  async addPlacements(set: PrefabSet) {
    const groups = new Map<number, StreamGroup>()
    const seeds = new Map<string, Chunk>()
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const add = (from: number, to: number) => {
      for (let i = from; i < to; i++) {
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
          group = this.createGroup(path)
          groups.set(pathIndex, group)
          const before = this.byPath.get(path)
          if (before) this.twins.set(path, [...(this.twins.get(path) ?? []), before])
          this.byPath.set(path, group)
        }
        const home = cellKey(position.x, position.z)
        const key = `${pathIndex}|${home}`
        let seed = seeds.get(key)
        if (!seed) {
          seed = this.createChunk(group, home)
          seeds.set(key, seed)
          group.seeds.push(seed)
        }
        seed.placements.push({ matrix: matrix.toArray(new Float32Array(16)), biome: this.field.dominantBiome(position.x, position.z) })
        seed.min.min(position)
        seed.max.max(position)
        seed.maxScale = Math.max(seed.maxScale, Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z))
      }
    }
    for (let i = 0; i < set.count && !this.cancelled; i += PLACE_STEP) {
      await this.budget.schedule(WorkPriority.Geometry, () => add(i, Math.min(set.count, i + PLACE_STEP)))
    }
    if (this.cancelled) {
      return
    }
    for (const seed of seeds.values()) {
      this.list(seed)
      this.unread.push(seed)
    }
    this.planDirty = true
  }

  // --- editing ---------------------------------------------------------------------------------

  private readonly byPath = new Map<string, StreamGroup>()
  /** Earlier groups of a prefab that came in several parts. */
  private readonly twins = new Map<string, StreamGroup[]>()

  /** The stream cell a place is in. */
  cellOf(x: number, z: number) {
    return cellKey(x, z)
  }

  /** How far a prefab reaches from its middle, once it was read. */
  extentOf(path: string) {
    const template = this.byPath.get(path)?.template
    return template ? templateExtent(template) : null
  }

  /** Resolves once the textures of what is loaded of a prefab are there. */
  async whenTextured(path: string) {
    const keys = () => (this.byPath.get(path)?.template?.items ?? []).flatMap((x) => x.materials.filter((key) => key !== null))
    const until = performance.now() + TEXTURED_TIME
    // It may still be its turn, among everything around the camera.
    while (!this.cancelled && this.isLoading && performance.now() < until && !keys().some((key) => this.materials.has(key))) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    await Promise.all(keys().map((key) => this.materials.whenLoaded(key)))
  }

  /** Whether a prefab turned out to have nothing to draw. */
  isEmpty(path: string) {
    return !!this.byPath.get(path)?.missing
  }

  /** The same, or it only has what can't be seen, like walls and volumes. */
  isUnseen(path: string) {
    const group = this.byPath.get(path)
    return !!group && (group.missing || (!!group.template && group.template.items.length + group.template.refs.length + group.template.lights.length === 0))
  }

  /** The same, or it only has lights besides. */
  isBare(path: string) {
    const group = this.byPath.get(path)
    return !!group && (group.missing || (!!group.template && group.template.items.length + group.template.refs.length === 0))
  }

  /** Whether what a prefab draws is known, and that it draws something. */
  isSeen(path: string) {
    return !!this.byPath.get(path)?.template && !this.isUnseen(path)
  }

  /** How many prefabs have nothing to draw, as far as is known. */
  get missing() {
    let count = 0
    for (const group of this.byPath.values()) {
      count += group.missing ? 1 : 0
    }
    return count
  }

  /**
   * Replaces what a prefab has in some stream cells. What was there stays until the new content shows, and
   * the promise resolves then.
   */
  async setPlacements(path: string, cells: Map<number, Placement[]>): Promise<void> {
    let group = this.byPath.get(path)
    if (!group) {
      group = this.createGroup(path)
      this.byPath.set(path, group)
    }
    const old: Chunk[] = []
    const added: Chunk[] = []
    const seeds: Chunk[] = []
    const position = new THREE.Vector3()
    for (const [home, placements] of cells) {
      for (const one of [group, ...(this.twins.get(path) ?? [])]) {
        old.push(...(one.homes.get(home) ?? []))
        one.homes.delete(home)
      }
      if (placements.length === 0) {
        continue
      }
      const seed = this.createChunk(group, home)
      seed.placements = placements
      for (const { matrix: m } of placements) {
        position.set(m[12], m[13], m[14])
        seed.min.min(position)
        seed.max.max(position)
        seed.maxScale = Math.max(seed.maxScale, Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]))
      }
      seeds.push(seed)
    }
    const drop = () => {
      const gone = new Set(old)
      // What was still being read may have turned into its parts since.
      for (const home of cells.keys()) {
        for (const one of [group, ...(this.twins.get(path) ?? [])]) {
          const list = one.homes.get(home)
          for (const chunk of list ?? []) if (chunk.from && gone.has(chunk.from)) gone.add(chunk)
          if (list) one.homes.set(home, list.filter((x) => !gone.has(x)))
        }
      }
      this.retire(gone)
      this.solids = this.solids.filter((x) => !gone.has(x.seed))
      this.lights.removeOf(gone)
      this.volumes.removeOf(gone)
    }
    if (group.missing || seeds.length === 0) {
      drop()
      return
    }
    group.seeds.push(...seeds)
    if (group.template) {
      // Not while the rest of it is being worked through: that picks up the new ones as well.
      if (!group.busy) {
        group.busy = true
        await this.runExpand(group, group.template).finally(() => (group.busy = false))
      }
    } else {
      seeds.forEach((x) => this.list(x))
    }
    this.planDirty = true
    this.planTime = -Infinity
    for (const { home } of seeds) {
      added.push(...(group.homes.get(home) ?? []))
    }
    const until = performance.now() + REPLACE_TIME
    const isWaiting = (chunk: Chunk) => !chunk.isDropped && chunk.state !== 'gone' && !chunk.ready && this.inRange(chunk, this.camera)
    while (!this.cancelled && performance.now() < until && (group.template ? seeds.flatMap((x) => group.homes.get(x.home) ?? []) : added).some(isWaiting)) {
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    if (!this.cancelled) {
      drop()
    }
  }

  private retire(gone: Set<Chunk>) {
    for (const chunk of gone) chunk.isDropped = true
    // All in one go: taking anything out looks through everything there is.
    this.unload(new Set([...gone].filter((x) => x.state === 'loaded' && x.ready)))
    for (const chunk of gone) if (chunk.state === 'pending') chunk.state = 'gone'
    this.planDirty = true
  }

  private createGroup(path: string | null): StreamGroup {
    return { path, template: null, instanced: false, version: 0, missing: false, busy: false, seeds: [], seen: [], known: 0, buried: 0, nearest: new Array(TIERS).fill(Infinity), homes: new Map(), isSettled: false }
  }

  private createChunk(group: StreamGroup, home = 0): Chunk {
    const chunk: Chunk = {
      id: this.nextId++,
      group,
      template: null,
      tier: TIERS - 1,
      lod: createLodState(),
      placements: [],
      min: new THREE.Vector3(Infinity, Infinity, Infinity),
      max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
      extent: 0,
      maxScale: 0,
      state: 'pending',
      ready: false,
      bytes: 0,
      tooBig: false,
      isBuried: null,
      listed: false,
      meshKeys: [],
      materialKeys: [],
      range: 0,
      rangeVersion: -1,
      rangeSettings: -1,
      sleepsUntil: 0,
      home,
      from: null,
      isDropped: false,
    }
    const list = group.homes.get(home)
    if (list) {
      list.push(chunk)
    } else {
      group.homes.set(home, [chunk])
    }
    return chunk
  }

  /** The template is known: its placements turn into chunks, one per tier and, for merged ones, per cell their parts are in. */
  private async runExpand(group: StreamGroup, template: TemplateData) {
    const steps = this.expand(group, template)
    let isDone = false
    while (!isDone && !this.cancelled) {
      await this.budget.schedule(WorkPriority.Geometry, () => {
        const until = performance.now() + EXPAND_TIME
        while (!isDone && performance.now() < until) {
          isDone = !!steps.next().done
        }
      })
    }
  }

  /** Turns a group's seeds into chunks. Big prefabs take a while, so it stops now and then. */
  private *expand(group: StreamGroup, template: TemplateData): Generator<void> {
    indexLods(template)
    yield
    group.template = template
    group.version++
    this.planDirty = true
    const extent = templateExtent(template)
    const count = group.seeds.reduce((sum, seed) => sum + seed.placements.length, 0)
    if (!group.isSettled) {
      group.isSettled = true
      group.instanced = count >= (template.items.length > BIG_PREFAB ? BIG_THRESHOLD : INSTANCE_THRESHOLD)
    }
    const sub = (items: RenderItem[]): TemplateData => ({ name: template.name, items, shadows: [], refs: [], colliders: [], volumes: [], lights: [] })
    let home = 0
    let from: Chunk | null = null
    const add = (tier: number, items: TemplateData, placements: Placement[], maxScale: number, lod: LodState) => {
      const chunk = this.createChunk(group, home)
      chunk.tier = tier
      chunk.template = items
      chunk.placements = placements
      chunk.maxScale = maxScale
      chunk.lod = lod
      chunk.from = from
      if (from?.isDropped) {
        chunk.isDropped = true
        chunk.state = 'gone'
      } else {
        this.list(chunk)
      }
      return chunk
    }
    const tiers = Array.from({ length: TIERS }, (_, tier) => sub(template.items.filter((item) => lodBand(item)?.tier === tier)))
    const hasStandIn = tiers[TIER_STANDIN].items.length > 0
    const at = new THREE.Vector3()
    const matrix = new THREE.Matrix4()
    // More may be added while this goes on.
    for (const seed of group.seeds) {
      seed.state = 'gone'
      home = seed.home
      from = seed
      if (seed.isDropped) {
        continue
      }
      for (const placement of template.volumes.length + template.lights.length > 0 ? seed.placements : []) {
        for (const light of template.lights) {
          this.lights.add(light, placement.matrix, seed)
        }
        for (const volume of template.volumes) {
          const placed = placeVolume(volume, placement.matrix)
          if (placed) {
            this.volumes.add(placed, seed)
          }
        }
      }
      if (template.colliders.length > 0) {
        this.solids.push({ seed, template, placements: seed.placements, min: seed.min, max: seed.max, extent: extent * Math.max(1, seed.maxScale) })
      }
      if (group.instanced) {
        const lod = createLodState(hasStandIn ? { parts: 1, ready: 0 } : null)
        tiers.forEach((items, tier) => {
          if (items.items.length > 0) {
            const chunk = add(tier, items, seed.placements, seed.maxScale, lod)
            chunk.min.copy(seed.min)
            chunk.max.copy(seed.max)
            chunk.extent = extent * seed.maxScale
          }
        })
        continue
      }
      for (const placement of seed.placements) {
        matrix.fromArray(placement.matrix as number[])
        const whole = hasStandIn ? { parts: 0, ready: 0 } : null
        const cells = new Map<number, { lod: LodState; items: RenderItem[][]; statics: Map<number, [number, number]>; min: THREE.Vector3; max: THREE.Vector3 }>()
        let count = 0
        for (const item of template.items) {
          if (++count % 256 === 0) {
            yield
          }
          const band = lodBand(item)
          if (!band) {
            continue
          }
          at.fromArray(item.lodCenter).applyMatrix4(matrix)
          const key = isStandIn(item) ? -1 : cellKey(at.x, at.z)
          let cell = cells.get(key)
          if (!cell) {
            cell = { lod: createLodState(whole), items: [[], [], [], []], statics: new Map(), min: at.clone(), max: at.clone() }
            cells.set(key, cell)
            if (whole && key >= 0) {
              whole.parts++
            }
          }
          cell.items[band.tier].push(item)
          cell.min.min(at)
          cell.max.max(at)
          const staticKey = staticCellKey(at.x, at.z)
          const heights = cell.statics.get(staticKey)
          if (!heights) {
            cell.statics.set(staticKey, [at.y, at.y])
          } else {
            heights[0] = Math.min(heights[0], at.y)
            heights[1] = Math.max(heights[1], at.y)
          }
        }
        for (const cell of cells.values()) {
          cell.items.forEach((items, tier) => {
            if (items.length > 0) {
              const chunk = add(tier, sub(items), [placement], seed.maxScale, cell.lod)
              chunk.cells = cell.statics
              const cx = Math.floor(cell.min.x / STREAM_CELL) * STREAM_CELL
              const cz = Math.floor(cell.min.z / STREAM_CELL) * STREAM_CELL
              chunk.area = [cx, cell.min.y, cz, cx + STREAM_CELL, cell.max.y, cz + STREAM_CELL]
              chunk.min.copy(cell.min)
              chunk.max.copy(cell.max)
              chunk.extent = STATIC_CELL
            }
          })
        }
      }
    }
    group.seeds = []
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
    let range = this.props.maxDistance
    if (chunk.template) {
      range = 0
      for (const item of chunk.template.items) {
        const radius = this.meshRadius.get(item.mesh)
        if (radius === undefined) {
          // Size unknown until the mesh is read: where its detail level ends is the most it can be.
          range = Math.max(range, this.props.drawDistance(item, Infinity))
        } else if (radius >= 0) {
          range = Math.max(range, this.props.drawDistance(item, radius * itemScale(item) * chunk.maxScale))
        }
      }
      range = range > 0 ? range + chunk.extent : 0
      if (range > BURIED_RANGE && this.isBuried(chunk)) {
        range = BURIED_RANGE
      }
    }
    chunk.range = range
    chunk.rangeVersion = group.version
    chunk.rangeSettings = this.settingsVersion
    return range
  }

  /** Whether a chunk is under the ground, as far as can be told before it is loaded. */
  private isBuried(chunk: Chunk) {
    if (chunk.isBuried !== null) {
      return chunk.isBuried
    }
    const { group, min, max } = chunk
    // More of what is under the ground everywhere else (train tunnels). Always looked at again close by.
    const isUsual = group.known >= 2 && group.buried === group.known
    const depth = isUsual ? 0 : BURIED_DEPTH
    if (!isUsual && group.instanced) {
      return false
    }
    const x = (min.x + max.x) / 2
    const z = (min.z + max.z) / 2
    return [this.field.heightAt(x, z), this.field.heightAt(min.x, min.z), this.field.heightAt(max.x, max.z), this.field.heightAt(min.x, max.z), this.field.heightAt(max.x, min.z)].every((ground) => ground > max.y + depth)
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
    const range = this.chunkRange(chunk)
    return range <= 0 ? Infinity : distance <= 0 ? 0 : distance / (range * LOAD_MARGIN)
  }

  /** What the reach is held against: one more copy of a prefab that is loaded anyway costs next to nothing. */
  private cost(chunk: Chunk, camera: THREE.Vector3) {
    if (chunk.group.instanced) {
      return chunk.group.nearest[chunk.tier]
    }
    // The coarse level of a monument nearby is light, and the first thing anyone misses: it goes last.
    const isMissed = chunk.tier >= COARSE_TIER && this.distanceTo(chunk, camera) < COARSE_KEPT
    return this.farness(chunk, camera) * (isMissed ? COARSE_WEIGHT : 1)
  }

  private inRange(chunk: Chunk, camera: THREE.Vector3) {
    if (chunk.isDropped) return false
    if (!chunk.template && this.isWithin(chunk, camera.x, camera.z, SOLID_REACH)) {
      return true
    }
    if (this.farness(chunk, camera) > 1 && this.farness(chunk, this.ahead) > 1) return false
    return this.reach >= 1 || this.cost(chunk, camera) <= this.reach
  }

  /** Goes by how the camera moved lately. A jump isn't a speed. */
  private lookAhead(camera: THREE.Vector3, now: number) {
    const seconds = Math.min(0.1, (now - this.updated) / 1000)
    this.updated = now
    const step = this.step.subVectors(camera, this.camera)
    const moved = step.length()
    this.travelled += moved
    if (seconds > 0) {
      if (moved > AHEAD_MOST) this.speed.setScalar(0)
      else this.speed.lerp(step.divideScalar(seconds), 1 - Math.exp(-seconds * AHEAD_EASE))
    }
    this.ahead.copy(this.speed).multiplyScalar(AHEAD_TIME).clampLength(0, AHEAD_MOST).add(camera)
  }

  /** Call every frame with the camera (Unity space) and its view frustum (Unity space). */
  update(camera: THREE.Vector3, frustum: THREE.Frustum) {
    if (this.cancelled) {
      return
    }
    const now = performance.now()
    this.lookAhead(camera, now)
    this.camera.copy(camera)
    if (this.planning) {
      this.stepPlan(now)
      return
    }
    const since = now - this.planTime
    const moved = this.planCamera.distanceToSquared(camera) > 16
    const unused = this.unusedMaterials.size > 0 && since > PLAN_ACTIVE
    if ((this.planDirty && since > PLAN_DIRTY) || (moved && since > PLAN_MOVED) || ((this.inFlight > 0 || this.canGrow(now)) && since > PLAN_ACTIVE) || unused) {
      this.planning = this.plan(camera.clone(), frustum.clone(), now)
      this.stepPlan(now)
    }
  }

  private stepPlan(start: number) {
    const most = this.speed.lengthSq() > 1 ? PLAN_TIME_MOVING : PLAN_TIME
    while (!this.planning!.next().done) {
      if (performance.now() - start > most) {
        return
      }
    }
    this.planning = null
  }

  /**
   * Unloads what the camera left far behind, then orders everything in range: on screen first,
   * nearest first. There can be tens of thousands of chunks, so it takes a few frames.
   */
  private *plan(camera: THREE.Vector3, frustum: THREE.Frustum, now: number): Generator<void, void> {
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
    const nearest = new Map<StreamGroup, number[]>()
    let n = 0
    // Only what is short of memory goes by it.
    const isTight = this.reach < 1 || this.used > this.memoryBudget * TIGHT
    for (const list of isTight ? [this.pending.slice(), this.loaded.slice()] : []) {
      for (const chunk of list) {
        let near = nearest.get(chunk.group)
        if (!near) {
          near = new Array(TIERS).fill(Infinity) as number[]
          nearest.set(chunk.group, near)
        }
        near[chunk.tier] = Math.min(near[chunk.tier], this.farness(chunk, camera))
        if (++n % PLAN_BATCH === 0) yield
      }
    }
    for (const [group, near] of nearest) {
      group.nearest = near
    }
    if (this.used > this.memoryBudget * KEEP_BELOW) yield* this.unloadFar(camera)
    yield
    this.disposeUnusedMaterials(MATERIAL_GRACE, DISPOSE_MOST)
    if (now - this.resized > RESIZE_TIME) {
      this.resized = now
      const distances = new Map<string, number>()
      for (const chunk of this.loaded.slice()) {
        const distance = this.distanceTo(chunk, camera)
        for (const key of chunk.materialKeys) {
          if (distance < (distances.get(key) ?? Infinity)) {
            distances.set(key, distance)
          }
        }
        if (++n % PLAN_BATCH === 0) yield
      }
      this.materialDistance = distances
      yield
      this.resizeTextures()
      yield
    }
    this.trim(camera, now)

    // In steps of PLAN_STEP metres rather than sorted: there can be tens of thousands.
    const candidates: Chunk[][] = []
    // More may come in at the end while this goes on, but none leave.
    const { pending } = this
    for (let i = 0, count = pending.length; i < count; i++) {
      const chunk = pending[i]
      if (chunk.sleepsUntil > this.travelled && chunk.rangeVersion === chunk.group.version && chunk.rangeSettings === this.settingsVersion) {
        if (++n % (PLAN_BATCH * 8) === 0) yield
        continue
      }
      if (++n % PLAN_BATCH === 0) yield
      // Reading what a prefab is made of takes no memory to speak of, and its volumes, lamps and walls count without its models.
      if (chunk.state !== 'pending' || (this.full && chunk.template)) {
        continue
      }
      if (chunk.tooBig || !this.inRange(chunk, camera)) {
        const range = this.chunkRange(chunk)
        const away = this.distanceTo(chunk, camera) - LOAD_PAD - range * LOAD_MARGIN - AHEAD_MOST
        if (away > 0) chunk.sleepsUntil = range > 0 ? this.travelled + away : Infinity
        continue
      }
      const d = Math.min(this.distanceTo(chunk, camera), this.distanceTo(chunk, this.ahead))
      this.sphere.center.addVectors(chunk.min, chunk.max).multiplyScalar(0.5)
      this.sphere.radius = chunk.min.distanceTo(chunk.max) * 0.5 + chunk.extent + 20
      const onScreen = frustum.intersectsSphere(this.sphere)
      const priority = (onScreen ? d : d * OFFSCREEN_WEIGHT + OFFSCREEN_PAD) + (chunk.template ? TIER_PAD[chunk.tier] : 0)
      ;(candidates[Math.floor(priority / PLAN_STEP)] ??= []).push(chunk)
    }
    // How far a prefab can be seen from is unknown until one of it was read, and most of the map turns
    // out to be out of range then. So only the first of each such prefab goes in.
    const unread = new Set<StreamGroup>()
    yield
    if (this.cancelled) {
      return
    }
    this.queue = []
    this.copies = []
    this.copyCursor = 0
    for (const step of candidates) {
      for (const chunk of step ?? []) {
        if (!chunk.template) {
          if (chunk.group.busy || unread.has(chunk.group)) {
            continue
          }
          unread.add(chunk.group)
        }
        ;(chunk.group.instanced && chunk.group.seen[chunk.tier] ? this.copies : this.queue).push(chunk)
      }
    }
    this.cursor = 0
    this.pump()
    if (this.inFlight === 0 && this.waiting === 0) {
      this.settle()
      this.grow(now)
    } else {
      this.progress.total = this.progress.done + this.inFlight + this.waiting
      this.report(STREAM_LABEL)
    }
  }

  /** Takes out loaded chunks the camera is well past, and lets go of what they held. */
  private *unloadFar(camera: THREE.Vector3): Generator<void, void> {
    const gone = new Set<Chunk>()
    let n = 0
    for (const chunk of this.loaded.slice()) {
      if (chunk.ready && chunk.state === 'loaded' && this.distanceTo(chunk, camera) > this.chunkRange(chunk) * UNLOAD_MARGIN + UNLOAD_PAD) {
        gone.add(chunk)
        if (gone.size >= UNLOAD_MOST) break
      }
      if (++n % PLAN_BATCH === 0) yield
    }
    // Some may have gone another way since.
    for (const chunk of gone) if (chunk.state !== 'loaded') gone.delete(chunk)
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

  private get waiting() {
    return this.queue.length - this.cursor + this.copies.length - this.copyCursor
  }

  private get concurrency() {
    const room = this.memoryBudget * TIGHT - this.used
    return room < 0 ? CONCURRENCY_TIGHT : Math.min(CONCURRENCY_MOST, Math.max(CONCURRENCY, Math.floor(room / ROOM_FOR_ONE)))
  }

  private pump() {
    if (this.cancelled || this.waiting === 0) {
      return
    }
    if (this.used >= this.memoryBudget) {
      // The next plan makes room, or finds that there is none to make.
      this.planDirty ||= !this.full
      this.queue = this.queue.slice(this.cursor).filter((chunk) => !chunk.template)
      this.cursor = 0
      this.copies = []
      this.copyCursor = 0
    }
    const isTight = this.used > this.memoryBudget * TIGHT
    while (this.copying < (isTight ? CONCURRENCY : COPIES) && this.copyCursor < this.copies.length) {
      const chunk = this.copies[this.copyCursor++]
      if (chunk.state === 'pending') {
        this.start(chunk, true)
      }
    }
    while (this.inFlight - this.copying < this.concurrency && this.cursor < this.queue.length) {
      const chunk = this.queue[this.cursor++]
      // While its template is being read, the rest of a group waits for what comes out of it.
      if (chunk.state === 'pending' && (chunk.template || !chunk.group.busy)) {
        this.start(chunk, false)
      }
    }
  }

  private start(chunk: Chunk, isCopy: boolean) {
    this.inFlight++
    this.copying += isCopy ? 1 : 0
    chunk.state = 'loading'
    this.load(chunk)
      .catch(() => {
        chunk.state = 'gone'
        this.progress.missing++
      })
      .finally(() => {
        this.inFlight--
        this.copying -= isCopy ? 1 : 0
        if (this.cancelled) {
          return
        }
        if (chunk.isDropped && chunk.state === 'pending') {
          chunk.state = 'gone'
        }
        this.progress.done++
        this.pump()
        if (this.inFlight === 0 && this.waiting === 0) {
          // Out of work for now; the next plan either finds more or settles.
          this.planDirty = true
          this.planTime = -Infinity
        } else {
          this.report(STREAM_LABEL)
        }
      })
  }

  private async load(chunk: Chunk) {
    const group = chunk.group
    if (!chunk.template) {
      group.busy = true
      try {
        const tries = this.failed.get(group.path!) ?? 0
        const template = await this.prefab(group.path!)
        const failed = this.failed.get(group.path!) ?? 0
        if (!template && failed > tries && failed < READ_TURNS) {
          chunk.state = 'pending'
          return
        }
        if (!template || template.items.length + template.colliders.length + template.volumes.length + template.lights.length === 0) {
          group.missing = true
          if (!template) {
            this.progress.missing++
          }
          for (const seed of group.seeds) {
            seed.state = 'gone'
          }
        } else {
          await this.runExpand(group, template)
        }
      } finally {
        group.busy = false
        this.planDirty = true
      }
      return
    }
    // What is known of its size may already put it out of range.
    if (this.cancelled || !this.inRange(chunk, this.camera)) {
      chunk.state = 'pending'
      return
    }
    const template = chunk.template
    const owner: Owner = { id: chunk.id, lod: chunk.lod, tier: chunk.tier, cells: chunk.cells, area: chunk.area }
    const meshKeys = meshKeysOf(template)
    const visible = this.props.visibilityMask(template, chunk.placements)
    if (!visible.includes(1)) {
      // Another biome's.
      chunk.state = 'gone'
      return
    }
    const materialKeys = materialKeysOf(template, visible)
    const learning = meshKeys.some((k) => !this.meshRadius.has(k))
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
        materials = await this.acquireMaterials(materialKeys, this.distanceTo(chunk, this.camera))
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
      content = await this.budget.schedule(WorkPriority.Geometry, () => this.commit(chunk, materialKeys, () => this.props.addInstanced(template, meshes, materials, chunk.placements, owner)))
    } else {
      // Merged content: decoded and baked in the merge worker by mesh key, so its meshes never
      // pass through the render thread; only the finished buffers come back.
      const materials = await this.acquireMaterials(materialKeys, this.distanceTo(chunk, this.camera))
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
      content = await this.budget.schedule(WorkPriority.Geometry, () => this.commit(chunk, materialKeys, () => this.props.addMerged(template, groups, materials, chunk.placements, owner)))
    }
    if (!content) {
      return
    }
    // Hidden until its programs are compiled; the textures it samples catch up on their own.
    await this.warmup.prepare(content.objects)
    chunk.ready = true
    group.seen[chunk.tier] = true
    content.reveal()
    if (chunk.isDropped) {
      this.retire(new Set([chunk]))
    }
    // Now that it can be taken out, the next plan may find room.
    this.planDirty ||= this.used > this.memoryBudget
  }

  /** Mesh sizes became known: what is in range has to be worked out again. */
  private learned(group: StreamGroup, learning: boolean) {
    if (learning) {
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
    if (chunk.isBuried === null) {
      chunk.isBuried = content.isBuried
      chunk.rangeVersion = -1
      chunk.group.known++
      chunk.group.buried += content.isBuried ? 1 : 0
      if (content.isBuried && chunk.group.known === 2) {
        chunk.group.version++
      }
    }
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
        lodMin: lodBand(item)?.min ?? 0,
        lodMax: lodBand(item)?.max ?? 0,
        castShadows: item.castShadows,
        isShadowOnly: item.isShadowOnly,
        materials: item.materials,
        hlodMax: item.hlodMax,
        hlodCenter: item.hlodCenter,
      })),
      meshKeys,
      placements: matrices,
      visible,
      materials: [...materials].filter(([, entry]) => !!entry).map(([key]) => key),
      tiled: [...materials].filter(([, entry]) => entry?.tiled).map(([key]) => key),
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
    this.copies = []
    this.solids = []
    this.unread = []
    this.resizes = []
    this.volumes.clear()
    this.lights.clear()
    this.materials.dispose()
    for (const pending of this.textures.values()) {
      pending.then((t) => t?.dispose())
    }
    this.textures.clear()
    this.textureRefs.clear()
    this.textureSizes.clear()
    this.textureLevels.clear()
    this.heldMaterials.clear()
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
