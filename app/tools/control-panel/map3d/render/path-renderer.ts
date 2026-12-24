import * as THREE from 'three'
import type { PathMeshSet, ProceduralAssets } from '../../../rust-files/library'
import { type MapPath, PathKind } from '../world/map-data'
import { type MeshData, packColors } from '../../../rust-files/unity/mesh'
import { STARVE_FRAMES } from './frame-budget'
import { type GeometryPool, PooledDraw, type PooledBuffers, type PooledRange } from './geometry-pool'
import type { MaterialEntry } from '../../../rust-files/render/material-factory'
import type { TerrainField } from './terrain-field'
import type { SolidMesh } from './collision-world'

/** PathList.CreateMeshTemplates: one mesh object per this many segments. */
const SEGMENTS_PER_CHUNK = 5
/** Roads sit this much above the terrain they're snapped to, on top of a depth offset, so they don't flicker into it. */
const ROAD_LIFT = 0.03
/** Geometry of a LOD no chunk has shown for this long (ms) is freed. */
const GEOMETRY_IDLE = 15000
/** Tracks farther away than this cast no shadow (m, at detail 1). */
const SHADOW_REACH = 160

export interface PathSettings {
  detail: number
  maxDistance: number
  shadows: boolean
}

/** Resource holds shared with the prop streamer, so path meshes reuse its caches. */
export interface PathResources {
  holdMeshes(keys: string[]): Promise<Map<string, MeshData | null>>
  dropMeshes(keys: string[]): void
  holdMaterials(keys: string[]): Promise<Map<string, MaterialEntry | null>>
  dropMaterials(keys: string[]): void
  /** Compiles the objects' shaders in the background; resolves once they can draw without stalling. */
  prepare(objects: THREE.Object3D[]): Promise<void>
}

interface Style {
  kind: PathKind
  /** LOD switch distances at detail 1: LOD i is drawn up to lodMax[i]; the last one up to maxDistance (Infinity) or its own. */
  lodMax: number[]
  snapToTerrain: boolean
  pivotAligned: boolean
  castShadow: boolean
  /** What it's like to walk on, by the names of the footstep sounds. */
  ground: string
}

const STYLES: Record<PathKind, Style> = {
  [PathKind.Road]: { kind: PathKind.Road, lodMax: [70, 220, Infinity], snapToTerrain: true, pivotAligned: false, castShadow: false, ground: 'concrete' },
  [PathKind.Rail]: { kind: PathKind.Rail, lodMax: [45, 160, 900], snapToTerrain: false, pivotAligned: true, castShadow: true, ground: 'gravel' },
}

interface Template {
  meshes: (MeshData | null)[]
  /** Bounds of the last LOD (PathMeshTemplate normalizes every LOD by it). */
  min: THREE.Vector3
  size: THREE.Vector3
}

interface Chunk {
  id: number
  key: number
  path: PathCurve
  style: Style
  template: Template
  material: THREE.Material
  stepIndex: number
  segmentCount: number
  stepSize: number
  origin: THREE.Vector3
  radius: number
  snapStart: boolean
  snapEnd: boolean
  /** Where each LOD's geometry is, once it was built. */
  ranges: (PooledRange | null)[]
  used: number[]
  shown: number
}

const tmpA = new THREE.Vector3()
const tmpB = new THREE.Vector3()

/** PathInterpolator, as PathList uses it. */
class PathCurve {
  readonly count: number
  readonly stepSize: number

  constructor(readonly path: MapPath) {
    this.count = path.points.length / 3
    this.stepSize = path.length / this.count
  }

  private index(distance: number) {
    return (distance / this.path.length) * (this.count - 1)
  }

  private read(array: Float32Array, i: number, out: THREE.Vector3) {
    return out.set(array[i * 3], array[i * 3 + 1], array[i * 3 + 2])
  }

  point(distance: number, out: THREE.Vector3) {
    const p = this.path
    if (p.length === 0) {
      return this.read(p.points, p.minIndex, out)
    }
    const num = this.index(distance)
    if (num <= p.minIndex) {
      return this.read(p.points, p.minIndex, out)
    }
    if (num >= p.maxIndex) {
      return this.read(p.points, p.maxIndex, out)
    }
    const i = Math.trunc(num)
    this.read(p.points, i, out)
    return out.lerp(this.read(p.points, i + 1, tmpA), num - i)
  }

  tangent(distance: number, out: THREE.Vector3) {
    const p = this.path
    const num = this.index(distance)
    if (p.length === 0 || num <= p.minIndex) {
      return this.read(p.tangents, p.minIndex, out)
    }
    if (num >= p.maxIndex) {
      return this.read(p.tangents, p.maxIndex, out)
    }
    const i = Math.trunc(num)
    return slerp(this.read(p.tangents, i, out), this.read(p.tangents, i + 1, tmpA), num - i, out)
  }

  cubicHermite(distance: number, out: THREE.Vector3) {
    const p = this.path
    const num = this.index(distance)
    if (p.length === 0 || num <= p.minIndex) {
      return this.read(p.points, p.minIndex, out)
    }
    if (num >= p.maxIndex) {
      return this.read(p.points, p.maxIndex, out)
    }
    const i = Math.trunc(num)
    const t = num - i
    const t2 = t * t
    const t3 = t * t2
    const h00 = 2 * t3 - 3 * t2 + 1
    const h10 = (t3 - 2 * t2 + t) * this.stepSize
    const h01 = -2 * t3 + 3 * t2
    const h11 = (t3 - t2) * this.stepSize
    const a = i * 3
    const b = (i + 1) * 3
    const pts = p.points
    const tan = p.tangents
    return out.set(
      h00 * pts[a] + h10 * tan[a] + h01 * pts[b] + h11 * tan[b],
      h00 * pts[a + 1] + h10 * tan[a + 1] + h01 * pts[b + 1] + h11 * tan[b + 1],
      h00 * pts[a + 2] + h10 * tan[a + 2] + h01 * pts[b + 2] + h11 * tan[b + 2]
    )
  }

  /** PathList.GetRadius, from the server's samples. */
  radius(distance: number) {
    const p = this.path
    const radii = p.radii
    if (radii.length === 0) {
      return p.width * 0.5
    }
    const f = Math.max(0, Math.min(radii.length - 1, distance / p.radiusStep))
    const i = Math.min(radii.length - 2, Math.floor(f))
    if (i < 0) {
      return radii[0]
    }
    return radii[i] + (radii[i + 1] - radii[i]) * (f - i)
  }
}

/** Vector3.Slerp (directions; both inputs are unit tangents). */
function slerp(a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3) {
  const dot = Math.max(-1, Math.min(1, a.dot(b)))
  const theta = Math.acos(dot) * t
  if (theta < 1e-5) {
    return out.copy(a).lerp(b, t)
  }
  tmpB.copy(b).addScaledVector(a, -dot)
  if (tmpB.lengthSq() < 1e-12) {
    return out.copy(a).lerp(b, t)
  }
  tmpB.normalize()
  const ax = a.x
  const ay = a.y
  const az = a.z
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  return out.set(ax * c + tmpB.x * s, ay * c + tmpB.y * s, az * c + tmpB.z * s)
}

/**
 * Roads and rails: the client's segment meshes (one per LOD) bent along each path the server sends,
 * as PathMeshTemplate does, in chunks of five segments. LODs are picked per chunk by distance, and
 * a LOD's geometry is only built once a chunk needs it.
 */
export class PathRenderer {
  readonly group = new THREE.Group()
  /** What draws, per material and page. */
  private readonly draws = new Map<string, { draw: PooledDraw; caster: PooledDraw | null; isReady: boolean }>()
  private readonly sphere = new THREE.Sphere()
  private readonly camera = new THREE.Vector3()
  private chunks: Chunk[] = []
  private readonly holds: { meshes: string[]; materials: string[] }[] = []
  private disposed = false
  private nextId = 0
  /** What segments are made from, per kind, once `build` has it. */
  private readonly kits = new Map<PathKind, { template: Template; main: THREE.Material; ring: THREE.Material }>()
  /** Frames the build queue has waited for budget. */
  private waited = 0
  private queue: { chunk: Chunk; lod: number }[] = []
  private readonly queued = new Set<string>()
  stats = { chunks: 0, drawn: 0, geometries: 0 }

  constructor(
    private readonly field: TerrainField,
    private readonly resources: PathResources,
    private settings: PathSettings,
    private readonly pool: GeometryPool
  ) {
    this.group.name = 'Paths'
  }

  setSettings(settings: PathSettings) {
    this.settings = settings
  }

  async build(paths: MapPath[], assets: ProceduralAssets) {
    const tasks: Promise<void>[] = []
    if (assets.roads && paths.some((p) => p.kind === PathKind.Road && p.hierarchy < 2)) {
      tasks.push(this.loadKit(assets.roads, STYLES[PathKind.Road]))
    }
    if (assets.rails && paths.some((p) => p.kind === PathKind.Rail)) {
      tasks.push(this.loadKit(assets.rails, STYLES[PathKind.Rail]))
    }
    await Promise.all(tasks)
    paths.forEach((path, i) => this.add(path, i))
  }

  /** Reads what roads and rails are made of, for paths that come later. */
  async loadKits(assets: ProceduralAssets) {
    await Promise.all([assets.roads && this.loadKit(assets.roads, STYLES[PathKind.Road]), assets.rails && this.loadKit(assets.rails, STYLES[PathKind.Rail])])
  }

  /** Draws a path under a key of the caller's, in place of what was there. Null takes it away. */
  setPath(key: number, path: MapPath | null) {
    const old = this.chunks.filter((x) => x.key === key)
    if (old.length > 0) {
      const gone = new Set(old)
      this.chunks = this.chunks.filter((x) => !gone.has(x))
      this.queue = this.queue.filter((x) => !gone.has(x.chunk))
      for (const chunk of old) {
        this.free(chunk)
      }
    }
    if (path) {
      this.add(path, key)
    }
    this.stats.chunks = this.chunks.length
  }

  private add(path: MapPath, key: number) {
    const kit = this.kits.get(path.kind)
    if (!kit || (path.kind === PathKind.Road && path.hierarchy >= 2)) {
      return
    }
    this.addChunks(key, new PathCurve(path), STYLES[path.kind], kit.template, path.kind === PathKind.Road && path.hierarchy === 0 ? kit.ring : kit.main)
    this.stats.chunks = this.chunks.length
  }

  /** What people stand on around a place: the simplest shapes, whose tops are as high as those of the finest within 2 cm. */
  *solidsNear(x: number, z: number, radius: number): Generator<SolidMesh> {
    for (const chunk of [...this.chunks]) {
      if (Math.hypot(chunk.origin.x - x, chunk.origin.z - z) > radius + chunk.radius) continue
      const buffers = this.generate(chunk, chunk.template.meshes.findLastIndex((mesh) => !!mesh))
      if (buffers) yield { positions: buffers.positions, indices: buffers.indices, material: chunk.style.ground }
    }
  }

  private async loadKit(set: PathMeshSet, style: Style) {
    const materialKeys = [...new Set([set.material, set.ringMaterial].filter((k): k is string => !!k))]
    const hold = { meshes: set.meshes, materials: materialKeys }
    this.holds.push(hold)
    const [meshes, materials] = await Promise.all([this.resources.holdMeshes(set.meshes), this.resources.holdMaterials(materialKeys)])
    if (this.disposed) {
      return
    }
    const list = set.meshes.map((k) => meshes.get(k) ?? null)
    const last = [...list].reverse().find((m) => !!m)
    const main = set.material ? materials.get(set.material)?.material : null
    if (!last || !main) {
      return
    }
    const template: Template = {
      meshes: list,
      min: new THREE.Vector3(last.boundsCenter[0] - last.boundsExtent[0], last.boundsCenter[1] - last.boundsExtent[1], last.boundsCenter[2] - last.boundsExtent[2]),
      size: new THREE.Vector3(last.boundsExtent[0] * 2, last.boundsExtent[1] * 2, last.boundsExtent[2] * 2),
    }
    if (template.size.x <= 0 || template.size.z <= 0) {
      return
    }
    const ring = set.ringMaterial ? materials.get(set.ringMaterial)?.material ?? main : main
    if (style.kind === PathKind.Road) {
      for (const material of new Set([main, ring])) {
        material.polygonOffset = true
        material.polygonOffsetFactor = -2
        material.polygonOffsetUnits = 0
      }
    }
    this.kits.set(style.kind, { template, main, ring })
  }

  /** PathList.CreateMeshTemplates. */
  private addChunks(key: number, curve: PathCurve, style: Style, template: Template, material: THREE.Material) {
    const path = curve.path
    const widthScale = style.pivotAligned ? 1 : path.width / template.size.x
    const segments = Math.trunc(path.length / (widthScale * template.size.z))
    if (segments <= 0) {
      return
    }
    const stepSize = path.length / segments
    // Roads snap both ends to the terrain unless they're loops; rails only where they don't join another track.
    const snapStart = style.kind === PathKind.Road ? !path.circular : !path.circular && !path.start
    const snapEnd = style.kind === PathKind.Road ? !path.circular : !path.circular && !path.end
    for (let j = 0; j < segments; j += SEGMENTS_PER_CHUNK) {
      const distance = j * stepSize + 0.5 * SEGMENTS_PER_CHUNK * stepSize
      const origin = path.spline ? curve.cubicHermite(distance, new THREE.Vector3()) : curve.point(distance, new THREE.Vector3())
      const segmentCount = Math.min(SEGMENTS_PER_CHUNK, segments - j)
      this.chunks.push({
        id: this.nextId++,
        key,
        path: curve,
        style,
        template,
        material,
        stepIndex: j,
        segmentCount,
        stepSize,
        origin,
        radius: segmentCount * stepSize * 0.5 + path.width,
        snapStart,
        snapEnd,
        ranges: template.meshes.map(() => null),
        used: template.meshes.map(() => 0),
        shown: -1,
      })
    }
  }

  /** PathMeshTemplate.GenerateImpl, for one LOD of one chunk. */
  private generate(chunk: Chunk, lod: number): PooledBuffers | null {
    const mesh = chunk.template.meshes[lod]
    if (!mesh) {
      return null
    }
    const { path: curve, style, template } = chunk
    const path = curve.path
    const field = this.field
    const min = template.min
    const size = template.size
    const count = mesh.vertexCount
    const total = count * chunk.segmentCount
    const positions = new Float32Array(total * 3)
    const normals = new Float32Array(total * 3)
    const uvs = new Float32Array(total * 2)
    const colors = new Uint8Array(total * 4)
    const indexCount = mesh.indices.length * chunk.segmentCount
    const indices = total > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount)
    const srcColors = (mesh.colors8 ?? packColors(mesh))
    const point = new THREE.Vector3()
    const tangent = new THREE.Vector3()
    const forward = new THREE.Vector3()
    const right = new THREE.Vector3()
    const up = new THREE.Vector3()
    const axisX = new THREE.Vector3()
    const axisY = new THREE.Vector3()
    const left = new THREE.Vector3()
    const rightEdge = new THREE.Vector3()
    const lift = style.kind === PathKind.Road ? ROAD_LIFT : 0
    for (let j = 0; j < chunk.segmentCount; j++) {
      const segmentStart = (chunk.stepIndex + j) * chunk.stepSize
      const vertexBase = j * count
      for (let k = 0; k < count; k++) {
        const vx = mesh.positions[k * 3]
        const vy = mesh.positions[k * 3 + 1]
        const vz = mesh.positions[k * 3 + 2]
        const t = style.pivotAligned ? 0.5 + vx / path.width : (vx - min.x) / size.x
        const height = style.pivotAligned ? vy : vy - min.y
        const along = (vz - min.z) / size.z
        const distance = segmentStart + along * chunk.stepSize
        if (path.spline) {
          curve.cubicHermite(distance, point)
        } else {
          curve.point(distance, point)
        }
        curve.tangent(distance, tangent)
        forward.set(tangent.x, 0, tangent.z).normalize()
        // rot90 * forward (Quaternion.Euler(0, 90, 0)), then the path's up.
        right.set(forward.z, 0, -forward.x)
        up.crossVectors(tangent, right)
        const radius = curve.radius(distance)
        left.copy(point).addScaledVector(right, -radius)
        rightEdge.copy(point).addScaledVector(right, radius)
        if (style.snapToTerrain) {
          left.y = field.heightAt(left.x, left.z)
          rightEdge.y = field.heightAt(rightEdge.x, rightEdge.z)
        }
        left.addScaledVector(up, path.meshOffset)
        rightEdge.addScaledVector(up, path.meshOffset)
        const f = style.pivotAligned ? t : Math.min(1, Math.max(0, t))
        const px = left.x + (rightEdge.x - left.x) * f
        const pz = left.z + (rightEdge.z - left.z) * f
        let py = left.y + (rightEdge.y - left.y) * f
        if ((chunk.snapStart && distance < 0.1) || (chunk.snapEnd && distance > path.length - 0.1)) {
          py = field.heightAt(px, pz)
        } else {
          py += height
        }
        const o = (vertexBase + k) * 3
        positions[o] = px
        positions[o + 1] = py + lift
        positions[o + 2] = pz
        // Quaternion.LookRotation(forward, up) applied to the template normal.
        axisX.crossVectors(up, forward)
        if (axisX.lengthSq() < 1e-10) {
          axisX.set(forward.z, 0, -forward.x)
        }
        axisX.normalize()
        axisY.crossVectors(forward, axisX)
        if (mesh.normals) {
          const nx = mesh.normals[k * 3]
          const ny = mesh.normals[k * 3 + 1]
          const nz = mesh.normals[k * 3 + 2]
          normals[o] = axisX.x * nx + axisY.x * ny + forward.x * nz
          normals[o + 1] = axisX.y * nx + axisY.y * ny + forward.y * nz
          normals[o + 2] = axisX.z * nx + axisY.z * ny + forward.z * nz
        } else {
          normals[o] = axisY.x
          normals[o + 1] = axisY.y
          normals[o + 2] = axisY.z
        }
        if (mesh.uv0) {
          uvs[(vertexBase + k) * 2] = mesh.uv0[k * 2]
          uvs[(vertexBase + k) * 2 + 1] = mesh.uv0[k * 2 + 1]
        }
        colors.set(srcColors.subarray(k * 4, k * 4 + 4), (vertexBase + k) * 4)
      }
      const indexBase = j * mesh.indices.length
      for (let i = 0; i < mesh.indices.length; i++) {
        indices[indexBase + i] = vertexBase + mesh.indices[i]
      }
    }
    return { positions, normals, uvs, uv1s: uvs, colors, indices }
  }

  private wantedLod(chunk: Chunk, camera: THREE.Vector3): number {
    const distance = Math.max(0, chunk.origin.distanceTo(camera) - chunk.radius)
    const lods = chunk.style.lodMax
    const detail = this.settings.detail
    for (let i = 0; i < lods.length; i++) {
      const max = lods[i] === Infinity ? this.settings.maxDistance : Math.min(lods[i] * detail, this.settings.maxDistance)
      if (distance < max && chunk.template.meshes[i]) {
        return i
      }
    }
    return -1
  }

  private show(chunk: Chunk, lod: number) {
    if (chunk.shown === lod || !this.canShow(chunk, lod)) {
      return
    }
    chunk.shown = lod
  }

  /** A LOD whose shaders are still compiling isn't switched to yet: the current one stays up meanwhile. */
  private canShow(chunk: Chunk, lod: number) {
    const range = lod >= 0 ? chunk.ranges[lod] : null
    return !range || this.drawOf(chunk, range).isReady
  }

  /** What draws a range, made with the first one of its material in its page. */
  private drawOf({ material, style }: Chunk, { page }: PooledRange) {
    const key = `${page.id}|${material.uuid}`
    let entry = this.draws.get(key)
    if (!entry) {
      const draw = new PooledDraw(key, this.pool, page, material)
      draw.mesh.receiveShadow = true
      draw.mesh.visible = false
      const caster = style.castShadow ? new PooledDraw(key, this.pool, page, material) : null
      const made = { draw, caster, isReady: false }
      entry = made
      this.draws.set(key, entry)
      this.group.add(draw.mesh)
      if (caster) {
        caster.mesh.castShadow = true
        caster.mesh.visible = false
        this.group.add(caster.mesh)
      }
      void this.resources.prepare([(caster ?? draw).mesh]).then(() => (made.isReady = true))
    }
    return entry
  }

  private free(chunk: Chunk) {
    chunk.ranges.forEach((range, lod) => this.freeLod(chunk, range, lod))
  }

  private freeLod(chunk: Chunk, range: PooledRange | null, lod: number) {
    if (range) {
      this.pool.give(range)
      chunk.ranges[lod] = null
      this.stats.geometries--
    }
  }

  private ensure(chunk: Chunk, lod: number) {
    const key = `${chunk.id}|${lod}`
    if (!this.queued.has(key)) {
      this.queued.add(key)
      this.queue.push({ chunk, lod })
    }
  }

  private build1(chunk: Chunk, lod: number) {
    if (chunk.ranges[lod]) {
      return
    }
    const buffers = this.generate(chunk, lod)
    if (!buffers) {
      return
    }
    const range = this.pool.take(buffers, 0, chunk.material.uuid)
    this.pool.upload(range, buffers)
    chunk.ranges[lod] = range
    this.drawOf(chunk, range)
    this.stats.geometries++
  }

  private listDrawn(isShadow: boolean, frustum: THREE.Frustum | null) {
    for (const { draw, caster } of this.draws.values()) {
      ;(isShadow ? caster : draw)?.begin()
    }
    let count = 0
    for (const chunk of this.chunks) {
      const range = chunk.shown >= 0 ? chunk.ranges[chunk.shown] : null
      if (!range || (isShadow && (!chunk.style.castShadow || chunk.origin.distanceTo(this.camera) - chunk.radius > SHADOW_REACH * this.settings.detail))) continue
      this.sphere.center.copy(chunk.origin)
      // Snapped to the ground it can be a little lower or higher than its path.
      this.sphere.radius = chunk.radius + 4
      if (frustum && !frustum.intersectsSphere(this.sphere)) continue
      const { draw, caster } = this.drawOf(chunk, range)
      ;(isShadow ? caster : draw)?.add(range)
      count++
    }
    for (const { draw, caster } of this.draws.values()) {
      draw.mesh.visible = !isShadow && draw.count > 0
      if (caster) caster.mesh.visible = isShadow && caster.count > 0
    }
    return count
  }

  /** Swaps what draws for what casts shadows, around the shadow pass. */
  beginShadows() {
    if (this.settings.shadows) this.listDrawn(true, null)
  }

  endShadows() {
    for (const { draw, caster } of this.draws.values()) {
      draw.mesh.visible = draw.count > 0
      if (caster) caster.mesh.visible = false
    }
  }

  /** `timeLeft` is what is left of the frame's shared streaming budget (ms), and `frustum` what the camera sees, in Unity space. */
  update(camera: THREE.Vector3, frustum: THREE.Frustum, timeLeft: () => number) {
    this.camera.copy(camera)
    if (this.chunks.length === 0) {
      this.listDrawn(false, frustum)
      return
    }
    const now = performance.now()
    for (const chunk of this.chunks) {
      const lod = this.wantedLod(chunk, camera)
      if (lod < 0) {
        this.show(chunk, -1)
        continue
      }
      chunk.used[lod] = now
      if (chunk.ranges[lod]) {
        this.show(chunk, lod)
      } else {
        this.ensure(chunk, lod)
        // Until it's built, a coarser (or finer) LOD that is there stands in.
        let stand = -1
        for (let i = lod + 1; i < chunk.ranges.length && stand < 0; i++) {
          if (chunk.ranges[i]) stand = i
        }
        for (let i = lod - 1; i >= 0 && stand < 0; i--) {
          if (chunk.ranges[i]) stand = i
        }
        if (stand >= 0) {
          chunk.used[stand] = now
        }
        this.show(chunk, stand)
      }
      // Free LODs that haven't been needed for a while.
      for (let i = 0; i < chunk.ranges.length; i++) {
        if (chunk.ranges[i] && i !== chunk.shown && now - chunk.used[i] > GEOMETRY_IDLE) {
          this.freeLod(chunk, chunk.ranges[i], i)
        }
      }
    }

    if (this.queue.length > 0) {
      // Nearest first.
      this.queue.sort((a, b) => a.chunk.origin.distanceToSquared(camera) - b.chunk.origin.distanceToSquared(camera))
      // Within the shared budget; after a few frames without, one build anyway so roads never starve.
      let built = 0
      while (this.queue.length > 0 && (timeLeft() > 0 || (built === 0 && this.waited >= STARVE_FRAMES))) {
        built++
        const { chunk, lod } = this.queue.shift()!
        this.queued.delete(`${chunk.id}|${lod}`)
        if (this.wantedLod(chunk, camera) !== lod) {
          continue
        }
        this.build1(chunk, lod)
        if (chunk.ranges[lod]) {
          chunk.used[lod] = now
          this.show(chunk, lod)
        }
      }
      this.waited = built === 0 ? this.waited + 1 : 0
    }
    this.stats.drawn = this.listDrawn(false, frustum)
  }

  dispose() {
    this.disposed = true
    this.pool.dispose()
    this.draws.clear()
    this.chunks = []
    this.queue = []
    this.queued.clear()
    this.group.clear()
    for (const hold of this.holds) {
      this.resources.dropMeshes(hold.meshes)
      this.resources.dropMaterials(hold.materials)
    }
    this.holds.length = 0
  }
}
