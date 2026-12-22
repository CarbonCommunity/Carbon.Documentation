import * as THREE from 'three'
import { type MeshData, packColors } from '../unity/mesh'
import { HLOD_LEVEL, type RenderItem, type TemplateData } from '../unity/scene-extract'
import type { MaterialEntry } from './material-factory'
import type { MergedGroup } from './static-merge'
/**
 * Merged geometry is uploaded to the GPU at most this many bytes per frame, ahead of being shown:
 * a big monument's buffers otherwise all upload in the frame it first appears.
 */
const UPLOAD_BYTES_PER_FRAME = 6 * 1024 * 1024
/**
 * No culling: every loaded prop draws, always at its finest LOD. Coarser LODs and monument HLOD
 * stand-ins are never built (see isFinest), and nothing is hidden by distance or view frustum;
 * the view distance alone decides what is loaded, and so what is drawn.
 */
/** Mesh decals lie on other surfaces, so they never cast shadows (they'd only shadow what they cover). */
function isDecal(material: THREE.Material | THREE.Material[]) {
  return !Array.isArray(material) && material.defines?.RUST_DECAL !== undefined
}

export function isFinest(item: RenderItem) {
  return item.lodLevel !== undefined ? item.lodLevel === finestLevels(item) : item.lodMin <= 0
}

/**
 * The finest level each LOD chain of a template can actually draw, by position in the chain, not by
 * distance (Rust's LOD states rarely start at 0 m). Usually 0; higher where the nearer states are
 * renderers the viewer skips, e.g. ground paving and road markings that are DeferredMeshDecals up
 * close and a plain mesh further out. Monument HLOD replacements never count.
 */
const chainFinest = new WeakMap<RenderItem, number>()
function finestLevels(item: RenderItem) {
  return chainFinest.get(item) ?? 0
}

/** Works out, once per template, each item's chain's finest drawable level (see isFinest). */
export function indexLodChains(template: TemplateData) {
  if (template.items.length === 0 || chainFinest.has(template.items[0])) {
    return
  }
  const finest = new Map<number, number>()
  for (const item of template.items) {
    if (item.lodChain >= 0 && item.lodLevel < HLOD_LEVEL) {
      finest.set(item.lodChain, Math.min(finest.get(item.lodChain) ?? Infinity, item.lodLevel))
    }
  }
  for (const item of template.items) {
    // HLOD replacements map to a level no chain has, so they never draw.
    const level = item.lodLevel >= HLOD_LEVEL ? -1 : item.lodChain >= 0 ? (finest.get(item.lodChain) ?? 0) : 0
    chainFinest.set(item, level)
  }
}

export interface Placement {
  /** Unity world matrix, column-major. */
  matrix: Float32Array | number[]
  /** TerrainBiome bit chosen for this instance (BiomeVisuals). */
  biome: number
}

export interface PropSettings {
  /** Objects are culled past radius × this (on top of their own LOD distances). */
  detailFactor: number
  maxDistance: number
  shadows: boolean
}

/**
 * Objects just added to the scene that stay hidden until reveal(): their shader programs compile in
 * the background first, so showing them never stalls a frame.
 */
export interface PendingContent {
  objects: THREE.Mesh[]
  reveal(): void
}

/** What one instance takes up: its matrix twice here and once on the GPU, and its culling data. */
const INSTANCE_BYTES = 250

/** Frees an attribute's array once it is on the GPU. */
function dropArray(this: THREE.BufferAttribute) {
  ;(this as { array: THREE.TypedArray | null }).array = null
}

interface GeometrySet {
  attributes: Record<string, THREE.BufferAttribute>
  submeshes: THREE.BufferGeometry[]
  mesh: MeshData
  radius: number
  center: THREE.Vector3
  bytes: number
}

class InstancedBatch {
  readonly object: THREE.InstancedMesh
  matrices = new Float32Array(16 * 16)
  centers = new Float32Array(16 * 3)
  spheres = new Float32Array(16 * 4)
  maxDistSq = new Float32Array(16)
  /** Monument HLOD: the instance only draws closer than sqrt(hlodMaxSq) to its hlod centre. */
  hlodCenters = new Float32Array(16 * 3)
  hlodMaxSq = new Float32Array(16).fill(Infinity)
  /** Instances were added or removed since the instance buffer was last written. */
  instancesChanged = true
  /** Who added each instance (a stream chunk), so it can be taken out again. */
  owners = new Int32Array(16)
  count = 0
  /** False until its shaders are compiled; draws nothing until then. */
  ready = false
  maxRange = 0
  readonly min = new THREE.Vector3(Infinity, Infinity, Infinity)
  readonly max = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
  private capacity = 0

  constructor(
    readonly key: string,
    readonly geometryKey: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    readonly minDistSq: number,
    castShadow: boolean
  ) {
    this.object = new THREE.InstancedMesh(geometry, material, 16)
    this.object.count = 0
    this.object.frustumCulled = false
    this.object.castShadow = castShadow
    this.object.receiveShadow = true
    this.object.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.capacity = 16
  }

  add(matrix: THREE.Matrix4, center: THREE.Vector3, sphere: THREE.Sphere, maxDist: number, owner: number, hlodCenter: THREE.Vector3 | null, hlodMax: number) {
    if (this.count === this.maxDistSq.length) {
      const grow = (a: Float32Array, fill = 0) => {
        const b = new Float32Array(a.length * 2).fill(fill)
        b.set(a)
        return b
      }
      this.matrices = grow(this.matrices)
      this.centers = grow(this.centers)
      this.spheres = grow(this.spheres)
      this.maxDistSq = grow(this.maxDistSq)
      this.hlodCenters = grow(this.hlodCenters)
      this.hlodMaxSq = grow(this.hlodMaxSq, Infinity)
      const owners = new Int32Array(this.owners.length * 2)
      owners.set(this.owners)
      this.owners = owners
    }
    const i = this.count++
    this.instancesChanged = true
    this.owners[i] = owner
    matrix.toArray(this.matrices, i * 16)
    center.toArray(this.centers, i * 3)
    this.spheres[i * 4] = sphere.center.x
    this.spheres[i * 4 + 1] = sphere.center.y
    this.spheres[i * 4 + 2] = sphere.center.z
    this.spheres[i * 4 + 3] = sphere.radius
    this.maxDistSq[i] = maxDist * maxDist
    if (hlodCenter) {
      hlodCenter.toArray(this.hlodCenters, i * 3)
      this.hlodMaxSq[i] = hlodMax * hlodMax
    } else {
      this.hlodMaxSq[i] = Infinity
    }
    this.maxRange = Math.max(this.maxRange, maxDist)
    this.min.min(center)
    this.max.max(center)
  }

  /** Takes out every instance these owners added, and shrinks the bounds to what is left. */
  removeOwners(owners: Set<number>) {
    let write = 0
    this.min.set(Infinity, Infinity, Infinity)
    this.max.set(-Infinity, -Infinity, -Infinity)
    this.maxRange = 0
    for (let i = 0; i < this.count; i++) {
      if (owners.has(this.owners[i])) {
        continue
      }
      if (write !== i) {
        this.matrices.copyWithin(write * 16, i * 16, i * 16 + 16)
        this.centers.copyWithin(write * 3, i * 3, i * 3 + 3)
        this.spheres.copyWithin(write * 4, i * 4, i * 4 + 4)
        this.maxDistSq[write] = this.maxDistSq[i]
        this.hlodCenters.copyWithin(write * 3, i * 3, i * 3 + 3)
        this.hlodMaxSq[write] = this.hlodMaxSq[i]
        this.owners[write] = this.owners[i]
      }
      this.min.x = Math.min(this.min.x, this.centers[write * 3])
      this.min.y = Math.min(this.min.y, this.centers[write * 3 + 1])
      this.min.z = Math.min(this.min.z, this.centers[write * 3 + 2])
      this.max.x = Math.max(this.max.x, this.centers[write * 3])
      this.max.y = Math.max(this.max.y, this.centers[write * 3 + 1])
      this.max.z = Math.max(this.max.z, this.centers[write * 3 + 2])
      this.maxRange = Math.max(this.maxRange, Math.sqrt(this.maxDistSq[write]))
      write++
    }
    if (write !== this.count) {
      this.instancesChanged = true
    }
    this.count = write
  }

  private ensureCapacity(n: number) {
    if (n <= this.capacity) {
      return
    }
    let capacity = this.capacity
    while (capacity < n) {
      capacity *= 2
    }
    const old = this.object
    const replacement = new THREE.InstancedMesh(old.geometry, old.material, capacity)
    replacement.frustumCulled = false
    replacement.castShadow = old.castShadow
    replacement.receiveShadow = true
    replacement.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    replacement.count = 0
    old.parent?.add(replacement)
    old.parent?.remove(old)
    old.dispose()
    ;(this as { object: THREE.InstancedMesh }).object = replacement
    this.capacity = capacity
  }

  /**
   * Writes the instances worth drawing into the instance buffer: inside the view (with a margin for
   * shadow casters, whose shadow can fall into view from outside it) and within draw distance.
   * Every instance draws its finest LOD, so this never swaps detail, it only skips what can't be seen.
   */
  update(view: CullView) {
    if (!this.ready) {
      this.object.count = 0
      this.object.visible = false
      return
    }
    this.instancesChanged = false
    this.ensureCapacity(this.count)
    const out = this.object.instanceMatrix.array as Float32Array
    const margin = this.object.castShadow ? SHADOW_MARGIN : 0
    const sphere = cullSphere
    let n = 0
    for (let i = 0; i < this.count; i++) {
      const x = this.spheres[i * 4]
      const y = this.spheres[i * 4 + 1]
      const z = this.spheres[i * 4 + 2]
      const r = this.spheres[i * 4 + 3]
      const dx = x - view.position.x
      const dy = y - view.position.y
      const dz = z - view.position.z
      const reach = Math.sqrt(this.maxDistSq[i]) + r
      if (dx * dx + dy * dy + dz * dz > reach * reach) {
        continue
      }
      sphere.center.set(x, y, z)
      sphere.radius = r + margin
      if (!view.frustum.intersectsSphere(sphere)) {
        continue
      }
      out.set(this.matrices.subarray(i * 16, i * 16 + 16), n * 16)
      n++
    }
    this.object.count = n
    this.object.visible = n > 0
    if (n > 0) {
      this.object.instanceMatrix.clearUpdateRanges()
      this.object.instanceMatrix.addUpdateRange(0, n * 16)
      this.object.instanceMatrix.needsUpdate = true
    }
  }
}

interface StaticGroup {
  object: THREE.Mesh
  owner: number
  center: THREE.Vector3
  minDistSq: number
  maxDistSq: number
  /** Monument HLOD: drawn only closer than this to hlodCenter (null = no limit). */
  hlodCenter: THREE.Vector3 | null
  hlodMaxSq: number
  /** Shaders compiled. */
  ready: boolean
  /** Buffers on the GPU (uploaded ahead of time, within the per-frame byte budget). */
  uploaded: boolean
  /** Being uploaded this frame: drawn with an empty draw range, which uploads without drawing. */
  uploading: boolean
  removed: boolean
  bytes: number
}

/** The camera, in the props group's (Unity) space. */
export interface CullView {
  frustum: THREE.Frustum
  position: THREE.Vector3
}

/** How far outside the view a shadow caster still draws, so shadows cast into view don't vanish. */
const SHADOW_MARGIN = 30
const cullSphere = new THREE.Sphere()

const tmpMatrix = new THREE.Matrix4()
const tmpVec = new THREE.Vector3()
const tmpCenter = new THREE.Vector3()
const tmpSphere = new THREE.Sphere()

/**
 * Draws prefab content: repeated prefabs (trees, rocks, decor) as instanced batches with per-instance
 * LOD selection; one-off content (monuments, hand-built level scenes) merged into static batches per
 * material, LOD band and cell.
 */
export class PropRenderer {
  readonly group = new THREE.Group()
  private readonly geometries = new Map<string, GeometrySet>()
  private readonly batches = new Map<string, InstancedBatch>()
  private batchList: InstancedBatch[] = []
  private statics: StaticGroup[] = []
  /** Merged groups waiting for their buffers to be uploaded, and those uploading this frame. */
  private uploadQueue: StaticGroup[] = []
  private uploading: StaticGroup[] = []
  /** Batches each owner put instances in. */
  private readonly ownerBatches = new Map<number, Set<InstancedBatch>>()
  /** How many batches draw each geometry set. */
  private readonly geometryUsers = new Map<string, number>()
  private dirty = true
  private geometryBytes = 0
  stats = { instancedBatches: 0, staticGroups: 0, instances: 0, drawn: 0 }
  /** Biome lookup for placements that leave the choice per BiomeVisuals (biome < 0, e.g. level scenes). */
  biomeAt: ((x: number, z: number) => number) | null = null

  constructor(private settings: PropSettings) {
    this.group.name = 'Props'
  }

  /** Bytes the geometry in here takes up, on the GPU and beside it. */
  get bytes() {
    return this.geometryBytes + this.stats.instances * INSTANCE_BYTES
  }

  setSettings(settings: PropSettings) {
    this.settings = settings
    for (const batch of this.batchList) {
      batch.object.castShadow = settings.shadows && !isDecal(batch.object.material)
    }
    for (const s of this.statics) {
      s.object.castShadow = settings.shadows && !isDecal(s.object.material)
    }
    this.dirty = true
  }

  private geometry(key: string, mesh: MeshData): GeometrySet {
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
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...mesh.boundsCenter), Math.hypot(...mesh.boundsExtent))
      return geometry
    })
    // Kept here as well as on the GPU: the same arrays build the geometry again after it was unloaded.
    const arrays = new Set([...Object.values(attributes), ...submeshes.map((g) => g.index!)])
    const bytes = 2 * [...arrays].reduce((sum, a) => sum + a.array.byteLength, 0)
    this.geometryBytes += bytes
    set = {
      bytes,
      attributes,
      submeshes,
      mesh,
      radius: Math.max(0.05, Math.hypot(...mesh.boundsExtent)),
      center: new THREE.Vector3(...mesh.boundsCenter),
    }
    this.geometries.set(key, set)
    return set
  }

  /**
   * Out to the view distance, but small things stop once they'd be a few pixels tall: a 1 m object
   * at detail 1 draws to 160 m (detailFactor is 160 x the detail slider).
   */
  private maxDistanceFor(_item: RenderItem, radius: number) {
    return Math.min(this.settings.maxDistance, Math.max(radius, 0.05) * this.settings.detailFactor)
  }

  /** How far away an item of this world-space radius is drawn, with the current settings. */
  drawDistance(item: RenderItem, radius: number) {
    return this.maxDistanceFor(item, radius)
  }

  /** Nothing is drawn farther away than this. */
  get maxDistance() {
    return this.settings.maxDistance
  }

  private itemVisibleIn(item: RenderItem, biome: number, variants: Set<number>, placementMatrix: THREE.Matrix4) {
    if (item.biome === 0) {
      return true
    }
    if (biome < 0) {
      tmpVec.fromArray(item.biomeCenter).applyMatrix4(placementMatrix)
      biome = this.biomeAt?.(tmpVec.x, tmpVec.z) ?? 2
    }
    // BiomeVisuals: the instance's biome if the prefab has that variant, temperate otherwise.
    const chosen = variants.has(biome) ? biome : variants.has(2) ? 2 : [...variants][0]
    return item.biome === chosen
  }

  /** placements × items: 1 where the item shows for that placement (BiomeVisuals variants). */
  visibilityMask(template: TemplateData, placements: Placement[]) {
    indexLodChains(template)
    const variants = new Set(template.items.map((i) => i.biome).filter((b) => b !== 0))
    const items = template.items
    const mask = new Uint8Array(placements.length * items.length)
    const instanceMatrix = new THREE.Matrix4()
    placements.forEach((placement, p) => {
      instanceMatrix.fromArray(placement.matrix as number[])
      for (let i = 0; i < items.length; i++) {
        mask[p * items.length + i] = isFinest(items[i]) && this.itemVisibleIn(items[i], placement.biome, variants, instanceMatrix) ? 1 : 0
      }
    })
    return mask
  }

  private pending(objects: THREE.Mesh[], onReveal: () => void): PendingContent {
    return {
      objects,
      reveal: () => {
        onReveal()
        this.dirty = true
      },
    }
  }

  /** Repeated prefabs: one instanced batch per mesh × submesh × material × LOD band. owner can take them out again. */
  addInstanced(template: TemplateData, meshes: Map<string, MeshData | null>, materials: Map<string, MaterialEntry | null>, placements: Placement[], owner: number): PendingContent {
    indexLodChains(template)
    const variants = new Set(template.items.map((i) => i.biome).filter((b) => b !== 0))
    const instanceMatrix = new THREE.Matrix4()
    const itemMatrix = new THREE.Matrix4()
    const hlodCenter = new THREE.Vector3()
    const created: InstancedBatch[] = []
    let touched = this.ownerBatches.get(owner)
    if (!touched) {
      touched = new Set()
      this.ownerBatches.set(owner, touched)
    }
    for (const item of template.items) {
      const mesh = meshes.get(item.mesh)
      if (!mesh || !isFinest(item)) {
        continue
      }
      const set = this.geometry(item.mesh, mesh)
      itemMatrix.fromArray(item.matrix)
      for (let s = 0; s < set.submeshes.length; s++) {
        const materialKey = item.materials[Math.min(s, item.materials.length - 1)]
        const entry = materialKey ? materials.get(materialKey) : null
        if (!entry) {
          continue
        }
        const batchKey = `${item.mesh}|${s}|${materialKey}|${item.lodMin}|${item.lodMax}|${item.castShadows}`
        let batch = this.batches.get(batchKey)
        if (!batch) {
          batch = new InstancedBatch(batchKey, item.mesh, set.submeshes[s], entry.material, item.lodMin * item.lodMin, item.castShadows && this.settings.shadows && entry.kind !== 'decal')
          this.batches.set(batchKey, batch)
          this.batchList.push(batch)
          created.push(batch)
          this.group.add(batch.object)
          this.geometryUsers.set(item.mesh, (this.geometryUsers.get(item.mesh) ?? 0) + 1)
        }
        touched.add(batch)
        for (const placement of placements) {
          instanceMatrix.fromArray(placement.matrix as number[])
          if (!this.itemVisibleIn(item, placement.biome, variants, instanceMatrix)) {
            continue
          }
          tmpMatrix.multiplyMatrices(instanceMatrix, itemMatrix)
          tmpCenter.fromArray(item.lodCenter).applyMatrix4(instanceMatrix)
          tmpSphere.center.copy(set.center).applyMatrix4(tmpMatrix)
          tmpSphere.radius = set.radius * tmpMatrix.getMaxScaleOnAxis()
          const hlod = item.hlodMax !== undefined && item.hlodCenter ? hlodCenter.fromArray(item.hlodCenter).applyMatrix4(instanceMatrix) : null
          batch.add(tmpMatrix, tmpCenter, tmpSphere, this.maxDistanceFor(item, tmpSphere.radius), owner, hlod, item.hlodMax ?? Infinity)
        }
      }
      // A mesh none of whose submeshes had a material draws nothing: don't keep its buffers.
      if (!this.geometryUsers.has(item.mesh)) {
        this.disposeGeometry(item.mesh)
      }
    }
    this.dirty = true
    this.updateStats()
    return this.pending(
      created.map((b) => b.object),
      () => {
        for (const batch of created) {
          batch.ready = true
        }
      }
    )
  }

  /** Takes out everything these owners added: their instances, and their merged meshes. */
  removeOwners(owners: Set<number>) {
    const affected = new Set<InstancedBatch>()
    for (const owner of owners) {
      for (const batch of this.ownerBatches.get(owner) ?? []) {
        affected.add(batch)
      }
      this.ownerBatches.delete(owner)
    }
    const emptied = new Set<InstancedBatch>()
    for (const batch of affected) {
      batch.removeOwners(owners)
      if (batch.count > 0) {
        continue
      }
      emptied.add(batch)
      this.group.remove(batch.object)
      batch.object.dispose()
      this.batches.delete(batch.key)
      const users = (this.geometryUsers.get(batch.geometryKey) ?? 1) - 1
      if (users > 0) {
        this.geometryUsers.set(batch.geometryKey, users)
      } else {
        this.geometryUsers.delete(batch.geometryKey)
        this.disposeGeometry(batch.geometryKey)
      }
    }
    if (emptied.size > 0) {
      this.batchList = this.batchList.filter((b) => !emptied.has(b))
    }
    if (this.statics.some((s) => owners.has(s.owner))) {
      this.statics = this.statics.filter((s) => {
        if (!owners.has(s.owner)) {
          return true
        }
        this.group.remove(s.object)
        s.object.geometry.dispose()
        this.geometryBytes -= s.bytes
        s.removed = true
        return false
      })
    }
    this.dirty = true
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

  /**
   * One-off content, already baked into world space and merged per material / LOD band / cell by a
   * merge worker (StaticMerge): only buffer wrapping happens here. owner can take it out again.
   */
  addMerged(template: TemplateData, groups: MergedGroup[], materials: Map<string, MaterialEntry | null>, placements: Placement[], owner: number): PendingContent {
    indexLodChains(template)
    const created: StaticGroup[] = []
    const placementMatrix = new THREE.Matrix4()
    for (const g of groups) {
      const entry = materials.get(g.material)
      const item = template.items[g.item]
      if (!entry || !item || !isFinest(item)) {
        continue
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(g.positions, 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3))
      geometry.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2))
      geometry.setAttribute('uv1', new THREE.BufferAttribute(g.uv1s, 2))
      geometry.setAttribute('color', new THREE.BufferAttribute(g.colors, 4, true))
      geometry.setIndex(new THREE.BufferAttribute(g.indices, 1))
      for (const attribute of [...Object.values(geometry.attributes), geometry.index!]) {
        ;(attribute as THREE.BufferAttribute).onUpload(dropArray)
      }
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(g.sphere[0], g.sphere[1], g.sphere[2]), g.sphere[3])
      const object = new THREE.Mesh(geometry, entry.material)
      object.castShadow = item.castShadows && this.settings.shadows && entry.kind !== 'decal'
      object.frustumCulled = false
      object.receiveShadow = true
      object.matrixAutoUpdate = false
      object.visible = false
      this.group.add(object)
      const maxDist = this.maxDistanceFor(item, g.radius)
      let hlodCenter: THREE.Vector3 | null = null
      if (item.hlodMax !== undefined && item.hlodCenter) {
        placementMatrix.fromArray(placements[g.placement].matrix as number[])
        hlodCenter = new THREE.Vector3().fromArray(item.hlodCenter).applyMatrix4(placementMatrix)
      }
      const group: StaticGroup = {
        object,
        owner,
        center: new THREE.Vector3(...g.center),
        minDistSq: item.lodMin * item.lodMin,
        maxDistSq: maxDist * maxDist,
        hlodCenter,
        hlodMaxSq: hlodCenter ? item.hlodMax! * item.hlodMax! : Infinity,
        ready: false,
        uploaded: false,
        uploading: false,
        removed: false,
        bytes: g.positions.byteLength + g.normals.byteLength + g.uvs.byteLength + g.uv1s.byteLength + g.colors.byteLength + g.indices.byteLength,
      }
      this.statics.push(group)
      this.geometryBytes += group.bytes
      created.push(group)
    }
    this.dirty = true
    this.updateStats()
    return this.pending(
      created.map((s) => s.object),
      () => {
        for (const s of created) {
          s.ready = true
          if (!s.removed) {
            this.uploadQueue.push(s)
          }
        }
      }
    )
  }

  private updateStats() {
    this.stats.instancedBatches = this.batchList.length
    this.stats.staticGroups = this.statics.length
    this.stats.instances = this.batchList.reduce((sum, b) => sum + b.count, 0)
  }

  /** Re-selects LODs; cheap enough to run whenever the camera moved or turned. */
  /** Finishes last frame's uploads and starts the next ones, within the byte budget. */
  private stepUploads() {
    for (const s of this.uploading) {
      s.uploading = false
      s.uploaded = true
      s.object.geometry.setDrawRange(0, Infinity)
      s.object.frustumCulled = true
    }
    this.uploading.length = 0
    let bytes = 0
    while (this.uploadQueue.length > 0 && (this.uploading.length === 0 || bytes < UPLOAD_BYTES_PER_FRAME)) {
      const s = this.uploadQueue.shift()!
      if (s.removed) {
        continue
      }
      // Projected (so three.js uploads its buffers) but drawn with zero vertices.
      s.uploading = true
      s.object.geometry.setDrawRange(0, 0)
      s.object.frustumCulled = false
      this.uploading.push(s)
      bytes += s.bytes
    }
  }

  private readonly lastView = new THREE.Matrix4()
  private lastViewSet = false

  /**
   * Culls to the view: instanced batches per instance (only when the camera moved or instances
   * changed), static groups by draw distance here and by frustum in three.js itself, which also
   * culls them against the shadow camera in the shadow pass.
   */
  update(view: CullView, viewProjection: THREE.Matrix4) {
    const uploads = this.uploadQueue.length > 0 || this.uploading.length > 0
    if (uploads) {
      this.stepUploads()
    }
    let moved = !this.lastViewSet
    if (!moved) {
      const a = this.lastView.elements
      const b = viewProjection.elements
      for (let i = 0; i < 16; i++) {
        if (Math.abs(a[i] - b[i]) > 1e-6 * Math.max(1, Math.abs(b[i]))) {
          moved = true
          break
        }
      }
    }
    if (!uploads && !this.dirty && !moved) {
      return
    }
    this.lastView.copy(viewProjection)
    this.lastViewSet = true
    this.dirty = false
    let drawn = 0
    for (const batch of this.batchList) {
      batch.update(view)
      drawn += batch.object.count > 0 ? 1 : 0
    }
    const sphere = cullSphere
    for (const s of this.statics) {
      let visible = s.uploading || s.uploaded
      if (visible && !s.uploading) {
        const bounds = s.object.geometry.boundingSphere!
        const reach = Math.sqrt(s.maxDistSq) + bounds.radius
        visible = bounds.center.distanceToSquared(view.position) <= reach * reach
        if (visible) {
          sphere.copy(bounds)
          sphere.radius += s.object.castShadow ? SHADOW_MARGIN : 0
          visible = view.frustum.intersectsSphere(sphere)
        }
      }
      s.object.visible = visible
      drawn += visible ? 1 : 0
    }
    this.stats.drawn = drawn
  }

  markDirty() {
    this.dirty = true
  }

  dispose() {
    for (const set of this.geometries.values()) {
      for (const g of set.submeshes) {
        g.dispose()
      }
    }
    for (const batch of this.batchList) {
      batch.object.dispose()
    }
    for (const s of this.statics) {
      s.object.geometry.dispose()
    }
    this.group.clear()
    this.geometries.clear()
    this.geometryBytes = 0
    this.batches.clear()
    this.batchList = []
    for (const s of this.statics) {
      s.removed = true
    }
    this.statics = []
    this.uploadQueue = []
    this.uploading = []
    this.ownerBatches.clear()
    this.geometryUsers.clear()
    this.dirty = true
    this.updateStats()
  }
}
