import * as THREE from 'three'
import { isMirrored, type MeshData, packColors, turnAround } from '../../../rust-files/unity/mesh'
import type { RenderItem, TemplateData } from '../../../rust-files/unity/scene-extract'
import type { MaterialEntry } from '../../../rust-files/render/material-factory'
import { type MergedGroup, STATIC_CELL } from '../../../rust-files/render/static-merge'
import { type GeometryPool, PooledDraw, type PooledRange } from './geometry-pool'
import type { Impostor, ImpostorPart, Impostors } from './impostors'
import type { Occlusion } from './occlusion'
import { indexLods, isStandIn, type LodBand, lodBand, type LodState } from './prop-lod'

/**
 * Merged geometry is uploaded to the GPU at most this many bytes per frame, ahead of being shown:
 * a big monument's buffers otherwise all upload in the frame it first appears.
 */
const UPLOAD_BYTES_PER_FRAME = 3 * 1024 * 1024
/** Less while the camera moves, as every frame counts then. */
const UPLOAD_BYTES_MOVING = 1024 * 1024
/** Objects smaller than this part of their distance cast no shadow: it would be a pixel or two. */
const SHADOW_SIZE = 1 / 120
/** After moving this far, content is put in order from near to far again, so near things hide far ones early. */
const SORT_DISTANCE = 40
/**
 * What shows is picked with some room around the view, so it holds until the camera moved this far (m) or
 * turned this much (cosine of about 3 degrees).
 */
const VIEW_ROOM = 1.16
/** More while what is next to the view gets left out anyway: then it holds for a turn of about 8 degrees. */
const SIFTED_ROOM = 1.36
const SIFTED_TURN = 0.9903
/** An owner is asked about as a whole, before what is in it, from this many things on. */
const ASK_WHOLE = 4
/** The next list of what is in reach is begun when this part of the room around the view is used up, and made for this long a frame (ms). */
const PICK_AHEAD = 0.25
const PICK_TIME = 0.5
/** Owners between looks at the clock. */
const PICK_BATCH = 128
/** Looking for what is hidden pays off while less than this part of what is in reach is left. The room around the view alone is a good part of it. */
const WORTH = 0.6
const WORTH_LEAST = 200
/** Otherwise it is left alone for this long (ms), or until the camera looks elsewhere (cosine of about 20 degrees). */
const REST = 1500
/** And only once it didn't pay off for this long (ms), as going back and forth between the two costs more than either. */
const REST_AFTER = 600
const REST_TURN = 0.94
const VIEW_MOVE = 1.5
const VIEW_MOVE_MOST = 12
/** What came into view stays this long (ms) at least, so nothing flickers at the edge of what hides it. */
const SEEN_HOLD = 250
/** And isn't looked at again for this long. */
const SEEN_SURE = 80
/** Newly loaded things are taken in at most this often (ms). */
const NEWS_INTERVAL = 90
const VIEW_TURN = 0.9986
/** Content wholly under the ground (train tunnels) only draws this close to the camera. */
export const BURIED_RANGE = 110
/** Trees whose coarsest model has fewer triangles than this don't need cards. */
const CARD_TRIANGLES = 60
const CARD_RADIUS = 1.5

/** Mesh decals lie on other surfaces, so they never cast shadows (they'd only shadow what they cover). */
function isDecal(material: THREE.Material | THREE.Material[]) {
  return !Array.isArray(material) && material.defines?.RUST_DECAL !== undefined
}

export interface Placement {
  /** Unity world matrix, column-major. */
  matrix: Float32Array | number[]
  /** TerrainBiome bit chosen for this instance (BiomeVisuals). */
  biome: number
}

export interface PropSettings {
  /** Objects are culled past radius × this. Detail levels switch farther out with it too. */
  detailFactor: number
  maxDistance: number
  shadows: boolean
}

/** Closer than this (m) everything draws, however little it shows. */
const BACKGROUND = 300
/** What is drawn goes on until it takes up this part of what it should, or it would come and go. */
const BACKGROUND_HELD = 0.7

/** detailFactor at which detail levels switch at the distances prop-lod.ts gives. */
const DETAIL_UNIT = 160

/** The content of one loaded chunk. */
export interface Owner {
  id: number
  /** What else of the same place is loaded, and which part of it this is. */
  lod: LodState
  tier: number
  /** Merged content: lowest and highest LOD centre per STATIC_CELL. */
  cells?: Map<number, [number, number]>
  /** Merged content: the COARSE_CELL it is all in, as min x, y, z and max x, y, z. */
  area?: number[]
}

/**
 * Objects just added to the scene that stay hidden until reveal(): their shader programs compile in
 * the background first, so showing them never stalls a frame.
 */
export interface PendingContent {
  objects: THREE.Mesh[]
  /** All of it is under the ground. */
  isBuried: boolean
  reveal(): void
}

/** What one instance takes up: its matrix here and on the GPU, and its culling data. */
const INSTANCE_BYTES = 170

interface GeometrySet {
  submeshes: THREE.BufferGeometry[]
  radius: number
  center: THREE.Vector3
  bytes: number
}

/** The box shadows are drawn in: around a line through its centre, along the light. */
export interface ShadowView {
  center: THREE.Vector3
  direction: THREE.Vector3
  radius: number
  /** Detail levels are the ones the camera sees. */
  camera: THREE.Vector3
  /** The shadows there are still right, unless something else casts them now. */
  isKept: boolean
}

/**
 * Holds objects that never move. Their world matrix is this group's, set once when they are added, and its
 * children are only the ones that draw this frame, so three.js never goes through the thousands that don't.
 */
class FixedGroup extends THREE.Group {
  constructor(name: string) {
    super()
    this.name = name
    this.matrixAutoUpdate = false
  }

  put(object: THREE.Object3D) {
    // Worked out from the parents' own matrices: three.js only keeps the world ones up to date for what it updates.
    this.matrixWorld.identity()
    for (let parent = this.parent; parent; parent = parent.parent) {
      this.matrixWorld.premultiply(parent.matrix)
    }
    object.matrixAutoUpdate = false
    object.matrixWorldAutoUpdate = false
    object.matrixWorld.copy(this.matrixWorld)
    // What draws was picked by the prop renderer already.
    object.frustumCulled = false
  }

  override updateMatrixWorld() {}
}

/** The instances one item of one chunk put in a batch. */
interface Segment {
  id: number
  batch: InstancedBatch
  band: LodBand
  isStandIn: boolean
  lod: LodState
  count: number
  matrices: Float32Array
  /** Bounding spheres (x, y, z, r). */
  spheres: Float32Array
  /** Where detail levels are measured from. */
  centers: Float32Array
  /** Middle of the monument each belongs to, where that has a stand-in. */
  wholes: Float32Array | null
  /** When each was in sight last. */
  seen: Int32Array
  minRadius: number
  maxRadius: number
  isBuried: boolean
  /** Cards that take over from it farther away. */
  impostor: Impostor | null
}

/** The cards of one chunk's trees. */
interface CardSegment {
  id: number
  impostor: Impostor
  key: string
  count: number
  /** As the card shader takes them (see impostors.ts). */
  cards: Float32Array
  centers: Float32Array
  radius: number
}

/** What is in reach and in view from somewhere, whether or not something hides it. */
interface Reach {
  owners: OwnerRecord[]
  segments: Segment[]
  statics: StaticGroup[]
  /** Up to where the segments and merged groups of each owner are, and the instances of each segment. */
  segmentEnds: number[]
  staticEnds: number[]
  instanceEnds: number[]
  /** Which instances of these segments. */
  picked: Int32Array
  pickedCount: number
  /** What it was made for. It holds until the camera moved this far (m) or turned this much (cosine). */
  position: THREE.Vector3
  forward: THREE.Vector3
  zoom: number
  slack: number
  turn: number
}

const createReach = (): Reach => ({ owners: [], segments: [], statics: [], segmentEnds: [], staticEnds: [], instanceEnds: [], picked: new Int32Array(4096), pickedCount: 0, position: new THREE.Vector3(Infinity, 0, 0), forward: new THREE.Vector3(), zoom: 0, slack: VIEW_MOVE, turn: VIEW_TURN })

function clearReach(reach: Reach) {
  for (const list of [reach.owners, reach.segments, reach.statics, reach.segmentEnds, reach.staticEnds, reach.instanceEnds]) list.length = 0
  reach.pickedCount = 0
}

let nextSegment = 1

/** One instanced draw: every instance of a mesh part with one material. */
class InstancedBatch {
  object: THREE.InstancedMesh
  /** The same, holding what casts shadows into view instead of what is in view. */
  caster: THREE.InstancedMesh | null = null
  segments = 0
  instances = 0
  /** False until its shaders are compiled; draws nothing until then. */
  ready = false
  /** Instances written so far this frame, and a hash of which they are. */
  written = 0
  hash = 0
  /** It shows enough to be worth its draw. */
  isWorth = true
  /** The hash of what is on the GPU. */
  private uploaded = 0
  private uploadedCaster = 0

  constructor(
    readonly key: string,
    readonly geometryKey: string,
    readonly castsShadow: boolean,
    readonly isShadowOnly: boolean,
    geometry: THREE.BufferGeometry,
    material: THREE.Material
  ) {
    this.object = this.create(geometry, material, 16)
  }

  private create(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number) {
    const object = new THREE.InstancedMesh(geometry, material, capacity)
    object.count = 0
    object.castShadow = this.castsShadow
    object.receiveShadow = true
    object.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    return object
  }

  /** An object with room for n instances, in place of one that is too small. */
  private grown(old: THREE.InstancedMesh, n: number, group: FixedGroup) {
    let capacity = old.instanceMatrix.count
    if (n <= capacity) {
      return old
    }
    while (capacity < n) {
      capacity *= 2
    }
    const object = this.create(old.geometry, old.material as THREE.Material, capacity)
    ;(object.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array)
    group.put(object)
    old.dispose()
    return object
  }

  /** Which instances of which segments were chosen since begin(), and up to where those of each segment are. */
  private chosen = new Int32Array(16)
  private readonly runs: Segment[] = []
  private readonly runEnds: number[] = []

  begin() {
    this.written = 0
    this.hash = 2166136261
    this.runs.length = this.runEnds.length = 0
  }

  /** From here on `choose` takes instances of this one. */
  open(segment: Segment) {
    this.runs.push(segment)
    this.runEnds.push(this.written)
    this.hash = Math.imul(this.hash ^ segment.id, 16777619)
  }

  choose(i: number) {
    if (this.written === this.chosen.length) {
      const more = new Int32Array(this.written * 2)
      more.set(this.chosen)
      this.chosen = more
    }
    this.chosen[this.written++] = i
    this.hash = Math.imul(this.hash ^ i, 16777619)
  }

  /** How much what was chosen takes up, counted until it is enough. */
  area(areaOf: (x: number, y: number, z: number, r: number) => number, enough: number) {
    let sum = 0
    for (let run = 0; run < this.runs.length; run++) {
      const { spheres } = this.runs[run]
      const end = this.runEnds[run + 1] ?? this.written
      for (let k = this.runEnds[run]; k < end; k++) {
        const i = this.chosen[k] * 4
        sum += areaOf(spheres[i], spheres[i + 1], spheres[i + 2], spheres[i + 3])
        if (sum >= enough) return sum
      }
    }
    return sum
  }

  /** Room for more casters. */
  reserve(extra: number, group: FixedGroup) {
    this.caster = this.grown(this.caster!, this.written + extra, group)
    return this.caster.instanceMatrix.array as Float32Array
  }

  makeCaster(group: FixedGroup) {
    if (!this.caster) {
      this.caster = this.create(this.object.geometry, this.object.material as THREE.Material, 16)
      group.put(this.caster)
    }
  }

  private finish(object: THREE.InstancedMesh, changed: boolean) {
    object.count = this.written
    if (changed && this.written > 0) {
      object.instanceMatrix.clearUpdateRanges()
      object.instanceMatrix.addUpdateRange(0, this.written * 16)
      object.instanceMatrix.needsUpdate = true
    }
  }

  /** Shows what was chosen since begin(). Only gathers it and sends it to the GPU if that isn't what is there already. */
  end(group: FixedGroup) {
    const isOther = this.hash !== this.uploaded
    if (isOther) {
      this.object = this.grown(this.object, this.written, group)
      const out = this.object.instanceMatrix.array as Float32Array
      let at = 0
      this.runs.forEach(({ matrices }, run) => {
        const end = this.runEnds[run + 1] ?? this.written
        for (let k = this.runEnds[run]; k < end; k++) {
          const from = this.chosen[k] * 16
          for (let j = 0; j < 16; j++) out[at++] = matrices[from + j]
        }
      })
    }
    this.finish(this.object, isOther)
    this.uploaded = this.hash
  }

  /** Gives whether something else casts shadows now. */
  endCaster() {
    const isOther = this.hash !== this.uploadedCaster || this.caster!.count !== this.written
    this.finish(this.caster!, isOther)
    this.uploadedCaster = this.hash
    return isOther
  }

  dispose() {
    for (const object of [this.object, this.caster]) {
      object?.dispose()
    }
  }
}

/** Distances of one STATIC_CELL, worked out once a frame for everything in it. */
interface StaticCell {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
  frame: number
  distance: number
}

interface StaticGroup {
  /** What draws it, in view and as a shadow. */
  draw: PooledDraw
  caster: PooledDraw | null
  range: PooledRange
  /** Its buffers, until they are on the GPU. */
  data: MergedGroup | null
  box: number[]
  /** When it was in sight last. */
  seen: number
  x: number
  y: number
  z: number
  r: number
  owner: OwnerRecord
  cell: StaticCell
  /** The whole chunk's cell, which the switch to the coarsest level goes by. */
  area: StaticCell
  isBuried: boolean
  band: LodBand
  isStandIn: boolean
  /** Never seen itself. */
  isShadowOnly: boolean
  /** Middle of the monument it belongs to, where that has a stand-in. */
  whole: THREE.Vector3 | null
  /** Radius of its biggest object. */
  radius: number
  /** Shaders compiled and buffers on the GPU (uploaded ahead of time, within the per-frame byte budget). */
  uploaded: boolean
  removed: boolean
  bytes: number
}

interface OwnerRecord extends Owner {
  x: number
  y: number
  z: number
  radius: number
  /** Largest object, which decides how far any of it shows. */
  reach: number
  minBand: number
  maxBand: number
  segments: Segment[]
  cards: CardSegment | null
  isBuried: boolean
  statics: StaticGroup[]
  staticCells: Map<number, StaticCell>
  /** The cell all of its merged content is in. */
  whole: StaticCell | null
  /** Merged groups not on the GPU yet. */
  waiting: number
  order: number
  /** When any of it was in sight last. */
  seen: number
  isGone: boolean
}

const tmpMatrix = new THREE.Matrix4()
const tmpVec = new THREE.Vector3()
const tmpCenter = new THREE.Vector3()

const setReady = (owner: Owner, isReady: boolean) => {
  const { lod, tier } = owner
  const before = lod.ready.some(Boolean)
  lod.ready[tier] = isReady
  const after = lod.ready.some(Boolean)
  if (lod.whole && before !== after && tier < lod.ready.length - 1) {
    lod.whole.ready += after ? 1 : -1
  }
}

/** Where a detail level starts, now: up close too while the next finer one isn't loaded. */
const bandStart = (band: LodBand, lod: LodState) => (band.isFarOnly || (band.finer >= 0 && lod.ready[band.finer]) ? band.min : 0)

/** The monument a stand-in replaces is loaded far enough to show instead of it. */
const isWholeReady = (lod: LodState) => !lod.whole || lod.whole.ready * 2 >= lod.whole.parts

/**
 * Draws prefab content: repeated prefabs (trees, rocks, decor) as instanced batches; one-off content
 * (monuments, hand-built level scenes) merged per material, detail level and cell.
 *
 * Every frame only what can be seen is drawn: in view, big enough at its distance, and at the detail level
 * for that distance. Whole chunks are ruled out or taken at once where possible. Shadows are drawn from
 * lists of their own, as what casts them is often outside the view.
 */
export class PropRenderer {
  readonly group = new THREE.Group()
  private readonly batchGroup = new FixedGroup('Instanced props')
  private readonly staticGroup = new FixedGroup('Merged props')
  private readonly casterGroup = new FixedGroup('Shadow casters')
  private readonly geometries = new Map<string, GeometrySet>()
  private readonly batches = new Map<string, InstancedBatch>()
  private readonly owners = new Map<number, OwnerRecord>()
  private ownerList: OwnerRecord[] = []
  private statics = new Set<StaticGroup>()
  /** Batches that draw something this frame, and in the shadow pass. */
  private touched = new Set<InstancedBatch>()
  private casting = new Set<InstancedBatch>()
  private drawnStatics: StaticGroup[] = []
  private castingStatics: StaticGroup[] = []
  private lastStatics: StaticGroup[] = []
  private lastCasting = 0
  /** Merged groups waiting for their buffers to be uploaded. */
  private uploadQueue: StaticGroup[] = []
  private readonly draws = new Map<string, PooledDraw>()
  /** How many batches draw each geometry set. */
  private readonly geometryUsers = new Map<string, number>()
  private dirty = true
  private geometryBytes = 0
  private frame = 0
  /** Goes up whenever content comes or goes, for whoever keeps something made from it (the shadow map). */
  version = 0
  stats = { instancedBatches: 0, staticGroups: 0, instances: 0, drawn: 0, cards: 0 }
  /** Biome lookup for placements that leave the choice per BiomeVisuals (biome < 0, e.g. level scenes). */
  biomeAt: ((x: number, z: number) => number) | null = null
  /** Ground height (Unity space), to leave out what is under it. */
  groundAt: ((x: number, z: number) => number) | null = null
  /** Draws far trees. */
  private impostors: Impostors | null = null
  /** Says what something else hides. */
  occlusion: Occlusion | null = null
  /** What is in reach and in view, and the next list of that while it is made. */
  private inReach = createReach()
  private nextReach = createReach()
  private picking: Generator<void, void> | null = null

  constructor(
    private settings: PropSettings,
    private readonly pool: GeometryPool
  ) {
    this.group.name = 'Props'
    this.casterGroup.visible = false
    this.group.add(this.batchGroup, this.staticGroup, this.casterGroup)
  }

  setImpostors(impostors: Impostors) {
    this.impostors = impostors
    this.group.add(impostors.group)
    impostors.onReady = () => {
      this.dirty = true
    }
  }

  /** Whether something this wide with this highest point is under the ground all around. */
  private isUnderground(x: number, top: number, z: number, radius: number) {
    const ground = this.groundAt
    if (!ground) {
      return false
    }
    const r = radius * 0.7
    return ground(x, z) > top + 1 && ground(x - r, z - r) > top + 1 && ground(x + r, z - r) > top + 1 && ground(x - r, z + r) > top + 1 && ground(x + r, z + r) > top + 1
  }

  /** Bytes the geometry in here takes up, on the GPU and beside it. */
  get bytes() {
    return this.geometryBytes + this.stats.instances * INSTANCE_BYTES + (this.impostors?.bytes ?? 0)
  }

  setSettings(settings: PropSettings) {
    this.settings = settings
    this.changed()
  }

  private changed() {
    this.dirty = true
    this.version++
  }

  /** Mirrored copies have their own, as all copies in one draw have to face the same way. */
  private geometry(key: string, mesh: MeshData, isTurned = false): GeometrySet {
    let set = this.geometries.get(key)
    if (set) {
      return set
    }
    const attributes: Record<string, THREE.BufferAttribute> = {
      position: new THREE.BufferAttribute(mesh.positions, 3),
    }
    if (mesh.normals) {
      attributes.normal = new THREE.BufferAttribute(mesh.normals, 3)
    }
    attributes.uv = new THREE.BufferAttribute(mesh.uv0 ?? new Float32Array(mesh.vertexCount * 2), 2)
    // Rust's shaders read a second UV set (occlusion, detail, blend masks) and vertex colours (blend
    // weights, AO); meshes without them get uv0 and white, as Unity would.
    attributes.uv1 = mesh.uv1 ? new THREE.BufferAttribute(mesh.uv1, 2) : attributes.uv
    attributes.color = new THREE.BufferAttribute(mesh.colors8 ?? packColors(mesh), 4, true)
    const submeshes = mesh.submeshes.map((sub) => {
      const geometry = new THREE.BufferGeometry()
      for (const [name, attribute] of Object.entries(attributes)) {
        geometry.setAttribute(name, attribute)
      }
      const indices = mesh.indices.subarray(sub.start, sub.start + sub.count)
      geometry.setIndex(new THREE.BufferAttribute(indices instanceof Uint16Array ? indices.slice() : (indices as Uint32Array).slice(), 1))
      if (!mesh.normals) {
        geometry.computeVertexNormals()
      }
      if (isTurned) {
        turnAround(geometry.index!.array as Uint16Array | Uint32Array)
      }
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...mesh.boundsCenter), Math.hypot(...mesh.boundsExtent))
      return geometry
    })
    // Kept here as well as on the GPU: the same arrays build the geometry again after it was unloaded.
    const arrays = new Set([...Object.values(attributes), ...submeshes.map((g) => g.index!)])
    const bytes = 2 * [...arrays].reduce((sum, a) => sum + a.array.byteLength, 0)
    this.geometryBytes += bytes
    set = { bytes, submeshes, radius: Math.max(0.05, Math.hypot(...mesh.boundsExtent)), center: new THREE.Vector3(...mesh.boundsCenter) }
    this.geometries.set(key, set)
    return set
  }

  /** What the switch distances of detail levels are multiplied by. */
  private get stretch() {
    return Math.max(0.5, this.settings.detailFactor / DETAIL_UNIT)
  }

  /**
   * How far away an item of this world-space radius is drawn, with the current settings: out to the view
   * distance, but small things stop once they'd be a few pixels tall (a 1 m object at detail 1 draws to
   * 160 m), and fine detail levels where the next one takes over.
   */
  drawDistance(item: RenderItem, radius: number) {
    const band = lodBand(item)
    if (!band) {
      return 0
    }
    const bySize = Math.min(this.settings.maxDistance, Math.max(radius, 0.05) * this.settings.detailFactor)
    if (band.min * this.stretch > bySize) {
      return 0
    }
    const end = band.standIn > 0 && !isStandIn(item) ? Math.min(band.max, band.standIn + band.standInRadius * 2) : band.max
    return Math.min(bySize, end * this.stretch)
  }

  /** Nothing is drawn farther away than this. */
  get maxDistance() {
    return this.settings.maxDistance
  }

  private itemVisibleIn(item: RenderItem, biome: number, placementMatrix: THREE.Matrix4) {
    if (item.biome === 0) {
      return true
    }
    if (biome < 0) {
      tmpVec.fromArray(item.biomeCenter).applyMatrix4(placementMatrix)
      biome = this.biomeAt?.(tmpVec.x, tmpVec.z) ?? 2
    }
    return (item.biome & biome) !== 0
  }

  /** placements × items: 1 where the item shows for that placement (BiomeVisuals variants). */
  visibilityMask(template: TemplateData, placements: Placement[]) {
    indexLods(template)
    const items = template.items
    const mask = new Uint8Array(placements.length * items.length)
    const instanceMatrix = new THREE.Matrix4()
    placements.forEach((placement, p) => {
      instanceMatrix.fromArray(placement.matrix as number[])
      for (let i = 0; i < items.length; i++) {
        mask[p * items.length + i] = lodBand(items[i]) && this.itemVisibleIn(items[i], placement.biome, instanceMatrix) ? 1 : 0
      }
    })
    return mask
  }

  private own(owner: Owner): OwnerRecord {
    const record: OwnerRecord = { ...owner, x: 0, y: 0, z: 0, radius: -1, reach: 0, minBand: Infinity, maxBand: 0, segments: [], cards: null, isBuried: true, statics: [], staticCells: new Map(), whole: null, waiting: 0, order: 0, seen: 0, isGone: false }
    this.owners.set(owner.id, record)
    this.ownerList.push(record)
    return record
  }

  /** Makes the record's bounding sphere hold this one too. */
  private include(o: OwnerRecord, x: number, y: number, z: number, r: number) {
    if (o.radius < 0) {
      o.x = x
      o.y = y
      o.z = z
      o.radius = r
      return
    }
    const d = Math.hypot(x - o.x, y - o.y, z - o.z)
    if (d + r <= o.radius) {
      return
    }
    if (d + o.radius <= r) {
      o.x = x
      o.y = y
      o.z = z
      o.radius = r
      return
    }
    const radius = (d + r + o.radius) / 2
    const k = (radius - o.radius) / d
    o.x += (x - o.x) * k
    o.y += (y - o.y) * k
    o.z += (z - o.z) * k
    o.radius = radius
  }

  private includeBand(o: OwnerRecord, band: LodBand, radius: number) {
    o.reach = Math.max(o.reach, radius)
    o.minBand = Math.min(o.minBand, band.finer >= 0 ? band.min : 0)
    o.maxBand = Math.max(o.maxBand, band.max)
  }

  /** Repeated prefabs: one instanced batch per mesh × submesh × material. The owner's id can take them out again. */
  addInstanced(template: TemplateData, meshes: Map<string, MeshData | null>, materials: Map<string, MaterialEntry | null>, placements: Placement[], owner: Owner): PendingContent {
    const record = this.own(owner)
    const instanceMatrix = new THREE.Matrix4()
    const itemMatrix = new THREE.Matrix4()
    const created: InstancedBatch[] = []
    const cards = this.addCards(record, template, meshes, materials, placements)
    const isTurnedAt = placements.map((placement) => isMirrored(placement.matrix))
    const hasTurned = isTurnedAt.includes(true)
    const passes = template.items.flatMap((item) => {
      const isTurned = isMirrored(item.matrix)
      return hasTurned ? [{ item, isTurned: false }, { item, isTurned: true }] : [{ item, isTurned }]
    })
    for (const { item, isTurned } of passes) {
      const mesh = meshes.get(item.mesh)
      const band = lodBand(item)
      if (!mesh || !band) {
        continue
      }
      const isItemTurned = isMirrored(item.matrix)
      const shown = placements.filter((placement, i) => (isTurnedAt[i] !== isItemTurned) === isTurned && this.itemVisibleIn(item, placement.biome, instanceMatrix.fromArray(placement.matrix as number[])))
      if (shown.length === 0) {
        continue
      }
      const geometryKey = isTurned ? `${item.mesh}|turned` : item.mesh
      const set = this.geometry(geometryKey, mesh, isTurned)
      const hasWhole = band.standIn > 0
      const matrices = new Float32Array(shown.length * 16)
      const spheres = new Float32Array(shown.length * 4)
      const centers = new Float32Array(shown.length * 3)
      const wholes = hasWhole ? new Float32Array(shown.length * 3) : null
      let minRadius = Infinity
      let maxRadius = 0
      let isBuried = true
      itemMatrix.fromArray(item.matrix)
      shown.forEach((placement, i) => {
        instanceMatrix.fromArray(placement.matrix as number[])
        tmpMatrix.multiplyMatrices(instanceMatrix, itemMatrix).toArray(matrices, i * 16)
        tmpCenter.fromArray(item.lodCenter).applyMatrix4(instanceMatrix).toArray(centers, i * 3)
        const lod = tmpCenter
        const lx = lod.x
        const ly = lod.y
        const lz = lod.z
        const radius = set.radius * tmpMatrix.getMaxScaleOnAxis()
        tmpCenter.copy(set.center).applyMatrix4(tmpMatrix)
        spheres[i * 4] = tmpCenter.x
        spheres[i * 4 + 1] = tmpCenter.y
        spheres[i * 4 + 2] = tmpCenter.z
        spheres[i * 4 + 3] = radius
        minRadius = Math.min(minRadius, radius)
        maxRadius = Math.max(maxRadius, radius)
        if (isBuried) {
          const e = tmpMatrix.elements
          const [ex, ey, ez] = mesh.boundsExtent
          isBuried = this.isUnderground(tmpCenter.x, tmpCenter.y + Math.abs(e[1]) * ex + Math.abs(e[5]) * ey + Math.abs(e[9]) * ez, tmpCenter.z, radius)
        }
        this.include(record, tmpCenter.x, tmpCenter.y, tmpCenter.z, radius)
        this.include(record, lx, ly, lz, 0)
        if (wholes) {
          tmpVec.fromArray(isStandIn(item) ? item.lodCenter : item.hlodCenter!).applyMatrix4(instanceMatrix).toArray(wholes, i * 3)
        }
      })
      this.includeBand(record, band, maxRadius)
      record.isBuried &&= isBuried
      for (let s = 0; s < set.submeshes.length; s++) {
        const materialKey = item.materials[Math.min(s, item.materials.length - 1)]
        const entry = materialKey ? materials.get(materialKey) : null
        if (!entry) {
          continue
        }
        const key = `${geometryKey}|${s}|${materialKey}|${item.castShadows}|${!!item.isShadowOnly}`
        let batch = this.batches.get(key)
        if (!batch) {
          batch = new InstancedBatch(key, geometryKey, item.castShadows && entry.castsShadow && !isDecal(entry.material), !!item.isShadowOnly, set.submeshes[s], entry.material)
          this.batches.set(key, batch)
          created.push(batch)
          this.batchGroup.put(batch.object)
          this.geometryUsers.set(geometryKey, (this.geometryUsers.get(geometryKey) ?? 0) + 1)
        }
        batch.segments++
        batch.instances += shown.length
        record.segments.push({ id: nextSegment++, batch, band, isStandIn: isStandIn(item), lod: owner.lod, count: shown.length, matrices, spheres, centers, wholes, seen: new Int32Array(shown.length), minRadius, maxRadius, isBuried, impostor: band.max === Infinity ? cards : null })
      }
      // A mesh none of whose submeshes had a material draws nothing: don't keep its buffers.
      for (const key of [geometryKey, item.mesh]) {
        if (!this.geometryUsers.has(key)) {
          this.disposeGeometry(key)
        }
      }
    }
    this.updateStats()
    return {
      objects: created.map((b) => b.object),
      isBuried: record.isBuried && record.segments.length > 0,
      reveal: () => {
        for (const batch of created) {
          batch.ready = true
        }
        if (this.owners.get(owner.id) === record) {
          setReady(record, true)
        }
        this.changed()
      },
    }
  }

  /** Cards for the trees among these, for where they are far away. Null for what isn't a tree. */
  private addCards(record: OwnerRecord, template: TemplateData, meshes: Map<string, MeshData | null>, materials: Map<string, MaterialEntry | null>, placements: Placement[]): Impostor | null {
    if (!this.impostors) {
      return null
    }
    const items = template.items.filter((item) => !item.isShadowOnly && lodBand(item)?.max === Infinity)
    let triangles = 0
    let hasLeaves = false
    for (const item of items) {
      if (item.biome !== 0 || item.hlodCenter || isStandIn(item)) {
        return null
      }
      triangles += (meshes.get(item.mesh)?.indices.length ?? 0) / 3
      hasLeaves ||= item.materials.some((key) => !!key && materials.get(key)?.kind === 'foliage')
    }
    if (!hasLeaves || triangles < CARD_TRIANGLES) {
      return null
    }
    const parts: ImpostorPart[] = []
    for (const item of items) {
      const mesh = meshes.get(item.mesh)
      if (!mesh) {
        continue
      }
      const set = this.geometry(item.mesh, mesh)
      set.submeshes.forEach((geometry, s) => {
        const key = item.materials[Math.min(s, item.materials.length - 1)]
        const entry = key ? materials.get(key) : null
        if (entry && entry.kind !== 'decal' && !entry.material.transparent) {
          parts.push({ geometry, material: entry.material, matrix: new THREE.Matrix4().fromArray(item.matrix), loaded: entry.loaded })
        }
      })
    }
    const key = items.map((item) => `${item.mesh}|${item.materials.join()}`).join(';')
    const first = placements[0].matrix
    const impostor = this.impostors.acquire(key, parts, tmpVec.set(first[12], first[13], first[14]))
    const cards = new Float32Array(placements.length * 8)
    const centers = new Float32Array(placements.length * 3)
    const matrix = new THREE.Matrix4()
    let radius = 0
    placements.forEach((placement, i) => {
      const m = matrix.fromArray(placement.matrix as number[]).elements
      const scale = Math.hypot(m[4], m[5], m[6])
      const wide = Math.hypot(m[0], m[1], m[2])
      tmpVec.copy(impostor.center).applyMatrix4(matrix).toArray(cards, i * 8)
      cards[i * 8 + 3] = 1
      cards[i * 8 + 4] = Math.atan2(m[2], m[0])
      cards[i * 8 + 5] = impostor.halfWidth * wide
      cards[i * 8 + 6] = impostor.halfHeight * scale
      cards[i * 8 + 7] = 0
      tmpVec.fromArray(items[0].lodCenter).applyMatrix4(matrix).toArray(centers, i * 3)
      radius = Math.max(radius, Math.hypot(impostor.halfWidth * wide, impostor.halfHeight * scale))
    })
    record.cards = { id: nextSegment++, impostor, key, count: placements.length, cards, centers, radius }
    if (radius < CARD_RADIUS) {
      this.impostors.release(key)
      record.cards = null
      return null
    }
    return impostor
  }

  /**
   * One-off content, already baked into world space and merged per material / detail level / cell by a
   * merge worker (StaticMerge): only buffer wrapping happens here. The owner's id can take it out again.
   */
  addMerged(template: TemplateData, groups: MergedGroup[], materials: Map<string, MaterialEntry | null>, placements: Placement[], owner: Owner): PendingContent {
    const record = this.own(owner)
    const created: StaticGroup[] = []
    const [minX, minY, minZ, maxX, maxY, maxZ] = owner.area ?? [-1e9, -1e9, -1e9, 1e9, 1e9, 1e9]
    const area: StaticCell = { minX, minY, minZ, maxX, maxY, maxZ, frame: -1, distance: 0 }
    record.whole = area
    for (const g of groups) {
      const entry = materials.get(g.material)
      const item = template.items[g.item]
      const band = item && lodBand(item)
      if (!entry || !band) {
        continue
      }
      const [x, y, z, r] = g.sphere
      const castsShadow = item.castShadows && entry.castsShadow && !isDecal(entry.material)
      const range = this.pool.take(g, band.tier >= 2 ? 1 : 0, g.material)
      const draw = this.drawFor(range, g.material, entry, !!item.isShadowOnly)
      let whole: THREE.Vector3 | null = null
      if (band.standIn > 0) {
        tmpMatrix.fromArray(placements[g.placement].matrix as number[])
        whole = new THREE.Vector3().fromArray(isStandIn(item) ? item.lodCenter : item.hlodCenter!).applyMatrix4(tmpMatrix)
      }
      const group: StaticGroup = {
        draw,
        caster: castsShadow ? this.drawFor(range, g.material, entry, true) : null,
        range,
        data: g,
        box: g.box,
        seen: 0,
        x,
        y,
        z,
        r,
        owner: record,
        cell: band.max === Infinity ? area : this.staticCell(record, g.cell, y),
        area,
        isBuried: this.isUnderground(x, g.top, z, r),
        band,
        isStandIn: isStandIn(item),
        isShadowOnly: !!item.isShadowOnly,
        whole,
        radius: g.radius,
        uploaded: false,
        removed: false,
        bytes: g.positions.byteLength + g.normals.byteLength + g.uvs.byteLength + g.uv1s.byteLength + g.colors.byteLength + g.indices.byteLength,
      }
      this.include(record, x, y, z, r)
      this.includeBand(record, band, g.radius)
      record.isBuried &&= group.isBuried
      this.statics.add(group)
      record.statics.push(group)
      this.geometryBytes += group.bytes
      created.push(group)
    }
    record.waiting = created.length
    this.updateStats()
    return {
      objects: [...new Set(created.map((s) => (s.caster ?? s.draw).mesh))],
      isBuried: record.isBuried && created.length > 0,
      reveal: () => {
        if (this.owners.get(owner.id) !== record) {
          return
        }
        this.uploadQueue.push(...created)
        if (created.length === 0) {
          setReady(record, true)
        }
        this.dirty = true
      },
    }
  }

  /** The draw for everything of a material in a page. */
  private drawFor(range: PooledRange, materialKey: string, entry: MaterialEntry, isShadow: boolean) {
    const key = `${range.page.id}|${materialKey}|${isShadow ? 1 : 0}`
    let draw = this.draws.get(key)
    if (!draw) {
      draw = new PooledDraw(key, this.pool, range.page, entry.material)
      draw.mesh.castShadow = isShadow
      draw.mesh.receiveShadow = true
      // Lying on other surfaces: before glass and the like.
      draw.mesh.renderOrder = entry.kind === 'decal' ? -1 : 0
      // Two passes would leave out all but the first piece in one of them.
      entry.material.forceSinglePass = true
      this.staticGroup.put(draw.mesh)
      this.draws.set(key, draw)
    }
    draw.users++
    return draw
  }

  private staticCell(record: OwnerRecord, key: number, y: number) {
    let cell = record.staticCells.get(key)
    if (!cell) {
      const x = (Math.floor(key / 2048) - 1024) * STATIC_CELL
      const z = ((key % 2048) - 1024) * STATIC_CELL
      const [minY, maxY] = record.cells?.get(key) ?? [y, y]
      cell = { minX: x, minY, minZ: z, maxX: x + STATIC_CELL, maxY, maxZ: z + STATIC_CELL, frame: -1, distance: 0 }
      record.staticCells.set(key, cell)
    }
    return cell
  }

  /** Takes out everything these owners added: their instances, and their merged meshes. */
  removeOwners(owners: Set<number>) {
    for (const id of owners) {
      const record = this.owners.get(id)
      if (!record) {
        continue
      }
      this.owners.delete(id)
      record.isGone = true
      setReady(record, false)
      for (const segment of record.segments) {
        const { batch } = segment
        batch.segments--
        batch.instances -= segment.count
        if (batch.segments > 0) {
          continue
        }
        batch.dispose()
        this.touched.delete(batch)
        this.casting.delete(batch)
        this.batches.delete(batch.key)
        const users = (this.geometryUsers.get(batch.geometryKey) ?? 1) - 1
        if (users > 0) {
          this.geometryUsers.set(batch.geometryKey, users)
        } else {
          this.geometryUsers.delete(batch.geometryKey)
          this.disposeGeometry(batch.geometryKey)
        }
      }
      if (record.cards) {
        this.impostors?.release(record.cards.key)
      }
      for (const s of record.statics) {
        this.pool.give(s.range)
        for (const draw of [s.draw, s.caster]) {
          if (draw && --draw.users === 0) {
            this.draws.delete(draw.key)
          }
        }
        s.data = null
        this.geometryBytes -= s.bytes
        s.removed = true
        this.statics.delete(s)
      }
    }
    this.ownerList = this.ownerList.filter((o) => !owners.has(o.id))
    this.drawnStatics = this.drawnStatics.filter((s) => !s.removed)
    this.castingStatics = this.castingStatics.filter((s) => !s.removed)
    this.listDrawn()
    this.changed()
    this.updateStats()
  }

  private disposeGeometry(key: string) {
    const set = this.geometries.get(key)
    if (!set) {
      return
    }
    for (const g of set.submeshes) {
      g.dispose()
    }
    this.geometryBytes -= set.bytes
    this.geometries.delete(key)
  }

  private updateStats() {
    this.stats.instancedBatches = this.batches.size
    this.stats.staticGroups = this.statics.size
    let instances = 0
    for (const batch of this.batches.values()) {
      instances += batch.instances
    }
    this.stats.instances = instances
  }

  /** Sends merged geometry to the GPU, within the byte budget. */
  private stepUploads(most: number) {
    let bytes = 0
    let next = 0
    while (next < this.uploadQueue.length && bytes < most) {
      const s = this.uploadQueue[next++]
      if (s.removed || !s.data) {
        continue
      }
      this.pool.upload(s.range, s.data)
      s.data = null
      s.uploaded = true
      bytes += s.bytes
      if (--s.owner.waiting === 0) {
        setReady(s.owner, true)
        this.version++
      }
    }
    this.uploadQueue.splice(0, next)
  }

  private readonly forward = new THREE.Vector3()
  private lastNews = 0
  private readonly wide = new THREE.Matrix4()
  private readonly wideFrustum = new THREE.Frustum()
  private readonly sortedAt = new THREE.Vector3(Infinity, 0, 0)
  /** The view's six planes, and the ceiling. */
  private readonly planes = new Float64Array(28)
  private ceiling = 1e9

  /** Leaves out what is wholly above a height, for when the camera is deep under the ground. */
  setCeiling(height: number) {
    const ceiling = Math.min(1e9, height)
    if (Math.abs(ceiling - this.ceiling) > 5) {
      this.ceiling = ceiling
      this.pickAnew()
    }
  }

  private reach = 1

  /** Small things show only this part as far away as the settings say. What is loaded stays the same. */
  setReach(reach: number) {
    if (reach === this.reach) return
    this.reach = reach
    this.dirty = true
  }

  private least = 0
  /** What a size at 1 m is multiplied by to get its part of the picture's height, twice. */
  private lens = 1

  /** What is in the background and takes up less of the picture than a square this high draws no more. 0 draws all of it. */
  setLeast(least: number) {
    if (least === this.least) return
    this.least = least
    this.dirty = true
  }

  /** Leaves out draws that only show a few pixels far away. Each costs as much as one that fills the picture. */
  private dropFaint(camera: THREE.Vector3) {
    const least = this.least ** 2
    const lens = (Math.PI * this.lens ** 2) / 4
    const areaOf = (x: number, y: number, z: number, r: number) => {
      const d2 = (x - camera.x) ** 2 + (y - camera.y) ** 2 + (z - camera.z) ** 2
      return d2 < BACKGROUND ** 2 ? Infinity : (lens * r * r) / d2
    }
    const draws = new Set<PooledDraw>()
    for (const { draw, x, y, z, radius } of this.drawnStatics) {
      if (!draws.has(draw)) {
        draws.add(draw)
        draw.area = 0
      }
      draw.area += areaOf(x, y, z, radius)
    }
    for (const draw of draws) draw.isWorth = draw.area >= least * (draw.isWorth ? BACKGROUND_HELD : 1)
    this.drawnStatics = this.drawnStatics.filter((s) => s.draw.isWorth)
    for (const batch of this.touched) {
      const wanted = least * (batch.isWorth ? BACKGROUND_HELD : 1)
      batch.isWorth = batch.area(areaOf, wanted) >= wanted
      if (!batch.isWorth) this.touched.delete(batch)
    }
  }

  private readPlanes(frustum: THREE.Frustum, slack: number) {
    frustum.planes.forEach(({ normal, constant }, i) => {
      this.planes[i * 4] = normal.x
      this.planes[i * 4 + 1] = normal.y
      this.planes[i * 4 + 2] = normal.z
      this.planes[i * 4 + 3] = constant + slack * 2
    })
    this.planes[25] = -1
    this.planes[27] = this.ceiling
  }

  /** 0: out of view, 1: partly in view, 2: all in view. */
  private inView(x: number, y: number, z: number, r: number) {
    const p = this.planes
    let whole = 2
    for (let i = 0; i < 28; i += 4) {
      const d = p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3]
      if (d < -r) return 0
      if (d < r) whole = 1
    }
    return whole
  }

  /** Works out what draws. Costs nothing while the camera stands still and nothing loads. position: the camera's, in Unity space. */
  update(camera: THREE.PerspectiveCamera, position: THREE.Vector3, isMoving = false) {
    const now = performance.now()
    this.lens = camera.projectionMatrix.elements[5]
    if (this.occlusion && (now > this.restUntil || camera.getWorldDirection(this.forward).dot(this.restForward) < REST_TURN)) {
      if (this.isResting) {
        this.isResting = false
        this.worthAt = now
        this.pickAnew()
      }
      const isOther = this.occlusion.look(camera, this.group.matrixWorld)
      // What is in reach is good for a few steps. What hides what changes with each of them.
      if (this.pick(camera, position, isMoving) || isOther) this.sift()
      if (!this.occlusion.isReady || this.isWorthIt) this.worthAt = now
      else if (now - this.worthAt > REST_AFTER) {
        this.isResting = true
        this.restUntil = now + REST
        camera.getWorldDirection(this.restForward)
        this.dirty = true
      }
    } else if (this.pick(camera, position, isMoving)) this.sift()
  }

  /** What is in reach has to be found again before anything is drawn. */
  private pickAnew() {
    this.inReach.position.x = Infinity
    this.picking = null
  }

  /** How much of the room a list has around the view is used up. From 1 on something may be missing in it. */
  private used({ position: from, forward, zoom, slack, turn }: Reach, position: THREE.Vector3, wanted: number) {
    if (zoom !== wanted) return Infinity
    return Math.max(from.distanceTo(position) / slack, (1 - forward.dot(this.forward)) / (1 - turn))
  }

  /**
   * Finds everything that is in reach and in view. That takes a few milliseconds, so it begins early and goes on over
   * several frames, unless the camera is too fast for that. Gives whether there is a new list.
   */
  private pick(camera: THREE.PerspectiveCamera, position: THREE.Vector3, isMoving = false) {
    if (this.uploadQueue.length > 0) {
      this.stepUploads(isMoving ? UPLOAD_BYTES_MOVING : UPLOAD_BYTES_PER_FRAME)
      this.dirty = true
    }
    camera.getWorldDirection(this.forward)
    const zoom = camera.projectionMatrix.elements[0] * 4096 + camera.projectionMatrix.elements[5]
    const now = performance.now()
    const used = this.used(this.inReach, position, zoom)
    const isUrgent = used >= 1
    // What came in shows a moment later, a few at a time.
    if (!this.picking && (used > PICK_AHEAD || (this.dirty && now - this.lastNews >= NEWS_INTERVAL))) {
      this.lastNews = now
      this.picking = this.gather(camera, position, zoom)
    }
    if (!this.picking) return false
    // One that was begun somewhere else is of no use.
    if (isUrgent && this.used(this.nextReach, position, zoom) > PICK_AHEAD) this.picking = this.gather(camera, position, zoom)
    while (!this.picking.next().done) {
      if (!isUrgent && performance.now() - now > PICK_TIME) return false
    }
    this.picking = null
    const last = this.inReach
    this.inReach = this.nextReach
    this.nextReach = last
    return true
  }

  /** Makes the next list, a few owners at a time. */
  private *gather(camera: THREE.PerspectiveCamera, position: THREE.Vector3, zoom: number): Generator<void, void> {
    const next = this.nextReach
    const { isSifted } = this
    clearReach(next)
    const { x: cx, y: cy, z: cz } = next.position.copy(position)
    next.forward.copy(this.forward)
    next.zoom = zoom
    next.turn = isSifted ? SIFTED_TURN : VIEW_TURN
    // From higher up everything is farther away, so moving changes less of what draws.
    const slack = (next.slack = Math.min(VIEW_MOVE_MOST, Math.max(VIEW_MOVE, (cy - (this.groundAt?.(cx, cz) ?? cy)) * 0.15)))
    // The camera's own projection, a little wider.
    this.wide.copy(camera.projectionMatrix)
    this.wide.elements[0] /= isSifted ? SIFTED_ROOM : VIEW_ROOM
    this.wide.elements[5] /= isSifted ? SIFTED_ROOM : VIEW_ROOM
    this.wide.multiply(camera.matrixWorldInverse).multiply(this.group.matrixWorld)
    this.wideFrustum.setFromProjectionMatrix(this.wide, THREE.WebGLCoordinateSystem, camera.reversedDepth)
    this.dirty = false
    this.frame++
    this.readPlanes(this.wideFrustum, slack)
    const isBelow = this.isUnderground(cx, cy + 1, cz, 0)
    this.impostors?.begin()
    if (this.sortedAt.distanceToSquared(next.position) > SORT_DISTANCE * SORT_DISTANCE) {
      this.sortedAt.copy(next.position)
      for (const o of this.ownerList) {
        o.order = Math.hypot(o.x - cx, o.y - cy, o.z - cz) - o.radius
      }
      this.ownerList.sort((a, b) => a.order - b.order)
      yield
    }
    const { maxDistance } = this.settings
    const detailFactor = this.settings.detailFactor * this.reach
    const stretch = this.stretch
    // Taking owners out makes another list, and those that are new come at the end of this one.
    const { ownerList } = this
    for (let i = 0; i < ownerList.length; i++) {
      if (i % PICK_BATCH === PICK_BATCH - 1) {
        yield
        // The shadows may have used the distances in between.
        this.frame++
      }
      const o = ownerList[i]
      if (o.isGone) continue
      const near = Math.hypot(o.x - cx, o.y - cy, o.z - cz) - o.radius
      if (near > Math.min(maxDistance, o.reach * detailFactor) || this.bandDistance(o, near, cx, cy, cz) > o.maxBand * stretch || (o.isBuried && !isBelow && near > BURIED_RANGE)) {
        continue
      }
      const seen = this.inView(o.x, o.y, o.z, o.radius)
      if (seen === 0) {
        continue
      }
      for (const segment of o.segments) {
        if (segment.batch.ready && !segment.batch.isShadowOnly && (!segment.isBuried || isBelow || near < BURIED_RANGE)) {
          this.pickFrom(next, segment, near, near + o.radius * 2, seen === 2, cx, cy, cz)
        }
      }
      if (o.cards?.impostor.ready) {
        this.writeCards(o.cards, near, near + o.radius * 2, seen === 2, cx, cy, cz)
      }
      for (const s of o.statics) {
        if (s.uploaded && !s.isShadowOnly && (!s.isBuried || isBelow || near < BURIED_RANGE) && this.isStaticInRange(s, cx, cy, cz)) {
          if (seen === 2 || this.inView(s.x, s.y, s.z, s.r) > 0) {
            next.statics.push(s)
          }
        }
      }
      if (next.segments.length > (next.segmentEnds.at(-1) ?? 0) || next.statics.length > (next.staticEnds.at(-1) ?? 0)) {
        next.owners.push(o)
        next.segmentEnds.push(next.segments.length)
        next.staticEnds.push(next.statics.length)
      }
    }
    this.stats.cards = this.impostors?.end() ?? 0
  }

  /** Looking for what is hidden takes time too. From above there is little of it, and then everything draws for a while. */
  private isResting = false
  private restUntil = 0
  private readonly restForward = new THREE.Vector3()
  private isWorthIt = true
  private worthAt = 0

  /** Something says what is hidden, and it is asked. */
  private get isSifted() {
    return !this.isResting && !!this.occlusion?.isReady
  }

  /** Leaves out what is hidden behind something else, and gets the rest ready to draw. */
  private sift() {
    const { touched } = this
    const occlusion = this.isSifted ? this.occlusion : null
    const now = Math.round(performance.now())
    const held = now - SEEN_HOLD
    const sure = now - SEEN_SURE
    touched.clear()
    this.drawnStatics.length = 0
    const { owners, segments, statics, segmentEnds, staticEnds, instanceEnds, picked } = this.inReach
    for (let at = 0; at < owners.length; at++) {
      const o = owners[at]
      if (o.isGone) continue
      const firstSegment = at ? segmentEnds[at - 1] : 0
      const firstStatic = at ? staticEnds[at - 1] : 0
      const firstInstance = firstSegment ? instanceEnds[firstSegment - 1] : 0
      const things = staticEnds[at] - firstStatic + (segmentEnds[at] > firstSegment ? instanceEnds[segmentEnds[at] - 1] - firstInstance : 0)
      if (occlusion && things >= ASK_WHOLE && o.seen < sure) {
        if (!occlusion.hidesSphere(o.x, o.y, o.z, o.radius)) o.seen = now
        else if (o.seen < held) continue
      }
      for (let k = firstSegment; k < segmentEnds[at]; k++) {
        const segment = segments[k]
        const from = k ? instanceEnds[k - 1] : 0
        const to = instanceEnds[k]
        const { batch, spheres, seen } = segment
        let isOpen = false
        for (let n = from; n < to; n++) {
          const i = picked[n]
          if (occlusion && seen[i] < sure) {
            if (!occlusion.hidesSphere(spheres[i * 4], spheres[i * 4 + 1], spheres[i * 4 + 2], spheres[i * 4 + 3])) seen[i] = now
            else if (seen[i] < held) continue
          }
          if (!isOpen) {
            isOpen = true
            if (!touched.has(batch)) {
              touched.add(batch)
              batch.begin()
            }
            batch.open(segment)
          }
          batch.choose(i)
        }
      }
      for (let k = firstStatic; k < staticEnds[at]; k++) {
        const s = statics[k]
        if (occlusion && s.seen < sure) {
          if (!occlusion.hidesBox(s.box)) s.seen = now
          else if (s.seen < held) continue
        }
        this.drawnStatics.push(s)
      }
    }
    this.isWorthIt = !occlusion || this.drawnStatics.length < statics.length * WORTH || statics.length < WORTH_LEAST
    if (this.least) this.dropFaint(this.inReach.position)
    for (const batch of touched) {
      batch.end(this.batchGroup)
    }
    this.listDrawn()
    this.stats.drawn = this.batchGroup.children.length + this.staticGroup.children.length
  }

  /** Hands three.js the objects that draw this frame. */
  private listDrawn() {
    const batches: THREE.Object3D[] = []
    for (const batch of this.touched) {
      if (batch.object.count > 0) {
        batches.push(batch.object)
      }
    }
    this.batchGroup.children = batches
    this.staticGroup.children = this.listStatics(this.drawnStatics, (s) => s.draw)
  }

  private listStatics(statics: StaticGroup[], drawOf: (s: StaticGroup) => PooledDraw) {
    const draws = new Set<PooledDraw>()
    for (const s of statics) {
      const draw = drawOf(s)
      if (!draws.has(draw)) {
        draws.add(draw)
        draw.begin()
      }
      draw.add(s.range)
    }
    return [...draws].map((draw) => draw.mesh)
  }

  private isStaticInRange(s: StaticGroup, cx: number, cy: number, cz: number) {
    const stretch = this.stretch
    const { band, whole, cell } = s
    if (whole) {
      const isFar = Math.hypot(whole.x - cx, whole.y - cy, whole.z - cz) - band.standInRadius > band.standIn * stretch
      if (s.isStandIn) {
        return isFar || !isWholeReady(s.owner.lod)
      }
      if (isFar) {
        return false
      }
    }
    const from = band.max === Infinity ? s.area : cell
    const until = band.isBeforeLast ? s.area : cell
    const d = this.cellDistance(from, cx, cy, cz)
    return (until === from ? d : this.cellDistance(until, cx, cy, cz)) < band.max * stretch && d >= bandStart(band, s.owner.lod) * stretch && d <= Math.min(this.settings.maxDistance, s.radius * this.settings.detailFactor * this.reach)
  }

  /**
   * The least distance the detail levels of an owner go by. For merged content that is the one to its cell, which can be
   * much closer than what is in it: going by that instead would leave out one level before the next one takes over.
   */
  private bandDistance(o: OwnerRecord, near: number, cx: number, cy: number, cz: number) {
    return o.whole ? Math.min(near, this.cellDistance(o.whole, cx, cy, cz)) : near
  }

  private cellDistance(cell: StaticCell, cx: number, cy: number, cz: number) {
    if (cell.frame !== this.frame) {
      cell.frame = this.frame
      const dx = Math.max(cell.minX - cx, 0, cx - cell.maxX)
      const dy = Math.max(cell.minY - cy, 0, cy - cell.maxY)
      const dz = Math.max(cell.minZ - cz, 0, cz - cell.maxZ)
      cell.distance = Math.sqrt(dx * dx + dy * dy + dz * dz)
    }
    return cell.distance
  }

  /** Adds the chunk's trees that are far enough away as cards. */
  private writeCards(segment: CardSegment, near: number, far: number, isWhole: boolean, cx: number, cy: number, cz: number) {
    const { impostor, count, cards, centers, radius } = segment
    const start = impostor.start * this.stretch
    const { maxDistance } = this.settings
    const detailFactor = this.settings.detailFactor * this.reach
    if (far < start) {
      return
    }
    const { array, at } = this.impostors!.reserve(impostor, count)
    const layer = impostor.layer
    let n = at
    let hash = segment.id
    const takesAll = isWhole && near >= start && far <= Math.min(maxDistance, radius * detailFactor * 0.5)
    for (let i = 0; i < count; i++) {
      const c = i * 8
      if (!takesAll) {
        const d = Math.hypot(centers[i * 3] - cx, centers[i * 3 + 1] - cy, centers[i * 3 + 2] - cz)
        const r = Math.max(cards[c + 5], cards[c + 6])
        if (d < start || d - r > Math.min(maxDistance, r * detailFactor) || (!isWhole && this.inView(cards[c], cards[c + 1], cards[c + 2], r * 1.3) === 0)) {
          continue
        }
        hash = Math.imul(hash ^ i, 16777619)
      }
      const o = n * 8
      for (let k = 0; k < 7; k++) {
        array[o + k] = cards[c + k]
      }
      array[o + 7] = layer
      n++
    }
    this.impostors!.wrote(impostor, n - at, hash)
  }

  /** Adds a segment's instances that are in reach and in view. near and far are the least and most any of them can be away. */
  private pickFrom(reach: Reach, segment: Segment, near: number, far: number, isWhole: boolean, cx: number, cy: number, cz: number) {
    const { band, count, spheres, centers, wholes } = segment
    const { maxDistance } = this.settings
    const detailFactor = this.settings.detailFactor * this.reach
    const stretch = this.stretch
    const start = bandStart(band, segment.lod) * stretch
    const end = (segment.impostor?.ready ? segment.impostor.start : band.max) * stretch
    if (near >= end || far < start || near > segment.maxRadius * detailFactor) {
      return
    }
    if (reach.picked.length < reach.pickedCount + count) {
      const more = new Int32Array(Math.max(reach.picked.length * 2, reach.pickedCount + count))
      more.set(reach.picked)
      reach.picked = more
    }
    const { picked } = reach
    const from = reach.pickedCount
    let n = from
    if (isWhole && !wholes && near >= start && far < end && far <= Math.min(maxDistance, segment.minRadius * detailFactor)) {
      for (let i = 0; i < count; i++) picked[n++] = i
      reach.pickedCount = n
      reach.segments.push(segment)
      reach.instanceEnds.push(n)
      return
    }
    for (let i = 0; i < count; i++) {
      const lx = centers[i * 3] - cx
      const ly = centers[i * 3 + 1] - cy
      const lz = centers[i * 3 + 2] - cz
      const d = Math.sqrt(lx * lx + ly * ly + lz * lz)
      const r = spheres[i * 4 + 3]
      if (d >= end || d < start || d - r > Math.min(maxDistance, r * detailFactor)) {
        continue
      }
      if (wholes) {
        const isFar = Math.hypot(wholes[i * 3] - cx, wholes[i * 3 + 1] - cy, wholes[i * 3 + 2] - cz) - band.standInRadius > band.standIn * stretch
        if (segment.isStandIn ? !isFar && isWholeReady(segment.lod) : isFar) {
          continue
        }
      }
      if (!isWhole && this.inView(spheres[i * 4], spheres[i * 4 + 1], spheres[i * 4 + 2], r) === 0) {
        continue
      }
      picked[n++] = i
    }
    reach.pickedCount = n
    if (n === from) return
    reach.segments.push(segment)
    reach.instanceEnds.push(n)
  }

  /** Works out what casts shadows into the box, for the shadow pass that follows. */
  updateCasters(view: ShadowView) {
    this.frame++
    const casting = this.casting
    casting.clear()
    const before = this.castingStatics
    this.castingStatics = this.lastStatics
    this.lastStatics = before
    this.castingStatics.length = 0
    const { center, direction, radius } = view
    const { x: cx, y: cy, z: cz } = view.camera
    const stretch = this.stretch
    const box = radius * Math.SQRT2
    /** How far a sphere's middle is from the line the box is built around. */
    const aside = (x: number, y: number, z: number) => {
      const dx = x - center.x
      const dy = y - center.y
      const dz = z - center.z
      const along = dx * direction.x + dy * direction.y + dz * direction.z
      return Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along))
    }
    for (const o of this.ownerList) {
      if (aside(o.x, o.y, o.z) > box + o.radius) {
        continue
      }
      const near = Math.max(0, Math.hypot(o.x - cx, o.y - cy, o.z - cz) - o.radius)
      if (o.reach < near * SHADOW_SIZE || this.bandDistance(o, near, cx, cy, cz) > o.maxBand * stretch) {
        continue
      }
      for (const segment of o.segments) {
        const { batch, band, spheres, centers, wholes, matrices } = segment
        const start = bandStart(band, segment.lod) * stretch
        const end = band.max * stretch
        if (!batch.ready || !batch.castsShadow || segment.isBuried || near >= end || near + o.radius * 2 < start) {
          continue
        }
        if (!casting.has(batch)) {
          casting.add(batch)
          batch.makeCaster(this.casterGroup)
          batch.begin()
        }
        const out = batch.reserve(segment.count, this.casterGroup)
        for (let i = 0; i < segment.count; i++) {
          const r = spheres[i * 4 + 3]
          const d = Math.hypot(centers[i * 3] - cx, centers[i * 3 + 1] - cy, centers[i * 3 + 2] - cz)
          if (d >= end || d < start || r < (d - r) * SHADOW_SIZE || aside(spheres[i * 4], spheres[i * 4 + 1], spheres[i * 4 + 2]) > box + r) {
            continue
          }
          if (wholes) {
            const isFar = Math.hypot(wholes[i * 3] - cx, wholes[i * 3 + 1] - cy, wholes[i * 3 + 2] - cz) - band.standInRadius > band.standIn * stretch
            if (segment.isStandIn ? !isFar && isWholeReady(segment.lod) : isFar) {
              continue
            }
          }
          out.set(matrices.subarray(i * 16, i * 16 + 16), batch.written++ * 16)
          batch.hash = Math.imul(batch.hash ^ (segment.id + i), 16777619)
        }
      }
      for (const s of o.statics) {
        if (s.caster && !s.isBuried && s.uploaded && s.radius >= (s.cell.frame === this.frame ? s.cell.distance : near) * SHADOW_SIZE && this.isStaticInRange(s, cx, cy, cz)) {
          this.castingStatics.push(s)
        }
      }
    }
    let count = 0
    let isOther = false
    for (const batch of casting) {
      if (batch.written) count++
      if (batch.endCaster()) isOther = true
    }
    isOther ||= count !== this.lastCasting || before.length !== this.castingStatics.length || this.castingStatics.some((s, i) => s !== before[i])
    this.lastCasting = count
    return isOther
  }

  /** Swaps what draws for what casts shadows, around the shadow pass. */
  beginShadows() {
    const casters: THREE.Object3D[] = []
    for (const batch of this.casting) {
      if (batch.caster && batch.caster.count > 0) {
        casters.push(batch.caster)
      }
    }
    this.batchGroup.children = []
    this.casterGroup.children = casters
    this.casterGroup.visible = true
    this.staticGroup.children = this.listStatics(this.castingStatics, (s) => s.caster!)
  }

  endShadows() {
    this.casterGroup.visible = false
    this.casterGroup.children = []
    this.listDrawn()
  }

  dispose() {
    for (const batch of this.batches.values()) {
      batch.dispose()
    }
    for (const set of this.geometries.values()) {
      for (const g of set.submeshes) {
        g.dispose()
      }
    }
    for (const s of this.statics) {
      s.removed = true
    }
    this.geometries.clear()
    this.geometryBytes = 0
    this.batches.clear()
    this.owners.clear()
    this.ownerList = []
    this.statics.clear()
    this.touched.clear()
    this.casting.clear()
    this.picking = null
    clearReach(this.inReach)
    clearReach(this.nextReach)
    this.pickAnew()
    this.drawnStatics = []
    this.castingStatics = []
    this.lastStatics = []
    this.uploadQueue = []
    this.draws.clear()
    this.pool.dispose()
    this.geometryUsers.clear()
    this.changed()
    this.updateStats()
  }
}
