import * as THREE from 'three'
import type { FoliageRule } from '../../../rust-files/library'
import { type MeshData, packColors } from '../../../rust-files/unity/mesh'
import { STARVE_FRAMES } from './frame-budget'
import type { MaterialEntry } from '../../../rust-files/render/material-factory'
import type { PathResources } from './path-renderer'
import type { TerrainField } from './terrain-field'

/** FoliagePlacement's range noise: one octave of simplex noise at this frequency, remapped to 0..1. */
const NOISE_FREQUENCY = 0.05
/** FoliagePlacement.lods: density and size change in this many distance rings. */
const LODS = 5
/** FoliageGrid.PLACEMENT_JITTER: how far (in grid spacings) an instance strays from its grid point. */
const JITTER = 0.5
/** Grass reaches this far at Object detail 1 (m). */
const BASE_DISTANCE = 60
/** Batches are rebuilt at most this often while cells keep changing (ms). */
const REBUILD_INTERVAL = 120

export interface GrassSettings {
  enabled: boolean
  detail: number
}

interface RuleState {
  rule: FoliageRule
  seed: number
  spacing: number
  state: 'idle' | 'loading' | 'ready' | 'failed'
  meshes: (MeshData | null)[]
  material: THREE.Material | null
}

interface Cell {
  key: number
  x: number
  z: number
  center: THREE.Vector3
  level: number
  /** Instance matrices per rule index (16 floats each), for the level they were generated at. */
  instances: Map<number, Float32Array>
}

class GrassBatch {
  object: THREE.InstancedMesh
  private capacity = 0

  constructor(
    readonly key: string,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material
  ) {
    this.object = this.create(64)
  }

  private create(capacity: number) {
    const object = new THREE.InstancedMesh(this.geometry, this.material, capacity)
    object.count = 0
    object.frustumCulled = false
    object.castShadow = false
    object.receiveShadow = true
    object.matrixAutoUpdate = false
    this.capacity = capacity
    return object
  }

  set(parts: Float32Array[], total: number, group: THREE.Group) {
    if (total > this.capacity) {
      let capacity = this.capacity
      while (capacity < total) {
        capacity *= 2
      }
      group.remove(this.object)
      this.object.dispose()
      this.object = this.create(capacity)
      group.add(this.object)
    }
    const out = this.object.instanceMatrix.array as Float32Array
    let offset = 0
    for (const part of parts) {
      out.set(part, offset)
      offset += part.length
    }
    this.object.count = total
    this.object.instanceMatrix.clearUpdateRanges()
    if (total > 0) {
      this.object.instanceMatrix.addUpdateRange(0, total * 16)
      this.object.instanceMatrix.needsUpdate = true
    }
  }

  dispose() {
    this.object.dispose()
  }
}

// --- noise and hashing ---------------------------------------------------------------------------

const GRAD = [1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1]
const PERM = new Uint8Array(512)
{
  // A fixed permutation (any will do: Rust's own noise is native, so the patterns can't match exactly).
  const p = new Uint8Array(256)
  for (let i = 0; i < 256; i++) p[i] = i
  let s = 0x2545f491
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = s % (i + 1)
    const t = p[i]
    p[i] = p[j]
    p[j] = t
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]
}

const F2 = 0.5 * (Math.sqrt(3) - 1)
const G2 = (3 - Math.sqrt(3)) / 6

/** 2D simplex noise, about -1..1. */
function simplex(x: number, y: number) {
  const s = (x + y) * F2
  const i = Math.floor(x + s)
  const j = Math.floor(y + s)
  const t = (i + j) * G2
  const x0 = x - (i - t)
  const y0 = y - (j - t)
  const i1 = x0 > y0 ? 1 : 0
  const j1 = 1 - i1
  const x1 = x0 - i1 + G2
  const y1 = y0 - j1 + G2
  const x2 = x0 - 1 + 2 * G2
  const y2 = y0 - 1 + 2 * G2
  const ii = i & 255
  const jj = j & 255
  let n = 0
  let t0 = 0.5 - x0 * x0 - y0 * y0
  if (t0 > 0) {
    const g = (PERM[ii + PERM[jj]] & 7) * 2
    t0 *= t0
    n += t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0)
  }
  let t1 = 0.5 - x1 * x1 - y1 * y1
  if (t1 > 0) {
    const g = (PERM[ii + i1 + PERM[jj + j1]] & 7) * 2
    t1 *= t1
    n += t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1)
  }
  let t2 = 0.5 - x2 * x2 - y2 * y2
  if (t2 > 0) {
    const g = (PERM[ii + 1 + PERM[jj + 1]] & 7) * 2
    t2 *= t2
    n += t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2)
  }
  return 70 * n
}

/** A well-mixed 32-bit hash of a grid point, rule and stream. */
function hash(x: number, z: number, seed: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ seed
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** Next value of a small xorshift stream, and its 0..1 fraction. */
function next(state: { s: number }) {
  let s = state.s
  s ^= s << 13
  s ^= s >>> 17
  s ^= s << 5
  state.s = s >>> 0
  return state.s / 4294967296
}

function stringSeed(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  }
  return h >>> 0
}

const smoothstep = (a: number, b: number, x: number) => {
  if (b <= a) {
    return x >= b ? 1 : 0
  }
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Grass, flowers and pebbles: FoliageGrid's procedural scatter, done on the CPU per cell around the
 * camera from the client's FoliagePlacement rules. Each rule places a jittered grid of instances at
 * its density where the terrain passes its filter (splat weight over the cut-off, biome, topology)
 * and the shared placement noise falls in its range; farther rings get fewer, larger instances.
 */
export class GrassRenderer {
  readonly group = new THREE.Group()
  private readonly rules: RuleState[]
  private readonly cells = new Map<number, Cell>()
  private readonly batches = new Map<string, GrassBatch>()
  private readonly geometries = new Map<string, THREE.BufferGeometry>()
  private readonly heldMeshes: string[] = []
  private readonly heldMaterials: string[] = []
  private dirty = false
  private lastRebuild = 0
  private disposed = false
  /** Frames the cell queue has waited for budget. */
  private waited = 0
  private readonly random = { s: 1 }
  stats = { cells: 0, instances: 0, batches: 0 }

  constructor(
    rules: FoliageRule[],
    private readonly cellSize: number,
    private readonly field: TerrainField,
    private readonly resources: PathResources,
    private settings: GrassSettings
  ) {
    this.group.name = 'Grass'
    this.rules = rules
      .filter((r) => r.density > 0 && r.material && r.meshes.some((m) => !!m))
      .map((rule) => ({ rule, seed: stringSeed(rule.name), spacing: 1 / Math.sqrt(rule.density), state: 'idle', meshes: [], material: null }))
  }

  setSettings(settings: GrassSettings) {
    this.settings = settings
    if (!settings.enabled) {
      this.clearCells()
    }
  }

  private get distance() {
    return Math.min(130, Math.max(30, BASE_DISTANCE * this.settings.detail))
  }

  /** Grows the grass in a part of the world again, after its ground changed. */
  refresh(x0: number, z0: number, x1: number, z1: number) {
    const size = this.cellSize
    for (const cell of this.cells.values()) {
      if (cell.x * size <= x1 && (cell.x + 1) * size >= x0 && cell.z * size <= z1 && (cell.z + 1) * size >= z0) {
        cell.level = -1
      }
    }
  }

  private clearCells() {
    if (this.cells.size === 0) {
      return
    }
    this.cells.clear()
    this.dirty = true
  }

  // --- placement -------------------------------------------------------------------------------

  /** SpawnFilter.GetFactor: 0 where the topology / biome tests fail, else the summed splat weight. */
  private filter(rule: FoliageRule, x: number, z: number) {
    const field = this.field
    if (rule.topologyAny !== -1 || rule.topologyAll !== 0 || rule.topologyNot !== 0) {
      const topology = field.topologyAt(x, z)
      if (rule.topologyAny !== -1 && (topology & rule.topologyAny) === 0) return 0
      if (rule.topologyNot !== 0 && (topology & rule.topologyNot) !== 0) return 0
      if (rule.topologyAll !== 0 && (topology & rule.topologyAll) !== rule.topologyAll) return 0
    }
    if (rule.biome !== -1 && (field.dominantBiome(x, z) & rule.biome) === 0) {
      return 0
    }
    return rule.splat === -1 ? 1 : field.splatAt(x, z, rule.splat)
  }

  /** Quick per-cell test: can this rule place anything here at all? */
  private ruleMayApply(rule: FoliageRule, x0: number, z0: number) {
    const size = this.cellSize
    let biomeOk = rule.biome === -1
    let splatMax = rule.splat === -1 ? 1 : 0
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 4; j++) {
        const x = x0 + (size * i) / 4
        const z = z0 + (size * j) / 4
        if (!biomeOk && (this.field.dominantBiome(x, z) & rule.biome) !== 0) biomeOk = true
        if (splatMax < 1 && rule.splat !== -1) splatMax = Math.max(splatMax, this.field.splatAt(x, z, rule.splat))
      }
    }
    return biomeOk && splatMax > rule.cutoff - rule.fade - 0.15
  }

  private generate(cell: Cell, level: number) {
    const size = this.cellSize
    const x0 = cell.x * size
    const z0 = cell.z * size
    const t = level / LODS
    const out = new Map<number, Float32Array>()
    const field = this.field
    const up = new THREE.Vector3()
    const axisX = new THREE.Vector3()
    const axisZ = new THREE.Vector3()
    const random = this.random
    for (let r = 0; r < this.rules.length; r++) {
      const state = this.rules[r]
      if (state.state === 'failed') {
        continue
      }
      const rule = state.rule
      const keep = 1 + (rule.distanceDensity - 1) * t
      if (keep <= 0.001 || !this.ruleMayApply(rule, x0, z0)) {
        continue
      }
      const lodScale = 1 + (rule.distanceScaling - 1) * t
      const spacing = state.spacing
      const ix0 = Math.ceil(x0 / spacing - 0.5)
      const ix1 = Math.ceil((x0 + size) / spacing - 0.5)
      const iz0 = Math.ceil(z0 / spacing - 0.5)
      const iz1 = Math.ceil((z0 + size) / spacing - 0.5)
      const values: number[] = []
      for (let iz = iz0; iz < iz1; iz++) {
        for (let ix = ix0; ix < ix1; ix++) {
          random.s = hash(ix, iz, state.seed) || 1
          // Rank first: thinning with distance keeps the same instances, so rings don't reshuffle.
          if (next(random) >= keep) continue
          const x = (ix + 0.5 + (next(random) * 2 - 1) * JITTER) * spacing
          const z = (iz + 0.5 + (next(random) * 2 - 1) * JITTER) * spacing
          const noise = 0.5 + 0.5 * simplex(x * NOISE_FREQUENCY, z * NOISE_FREQUENCY)
          const fade = Math.max(rule.rangeFade, 1e-4)
          const inRange = smoothstep(rule.rangeMin - fade * 0.5, rule.rangeMin + fade * 0.5, noise) * (1 - smoothstep(rule.rangeMax - fade * 0.5, rule.rangeMax + fade * 0.5, noise))
          if (next(random) >= inRange) continue
          const factor = this.filter(rule, x, z)
          if (factor <= 0) continue
          const pass = smoothstep(rule.cutoff - rule.fade, rule.cutoff + rule.fade, factor)
          if (next(random) >= pass) continue
          const scale = (1 + (next(random) * 2 - 1) * rule.randomScaling) * (1 + (Math.min(1, factor) - 1) * rule.filterScaling) * lodScale
          if (scale <= 0.01) continue
          const yaw = next(random) * Math.PI * 2
          const y = field.heightAt(x, z) + rule.heightOffset
          // Stand on the terrain's slope.
          const hx = field.heightAt(x + 0.5, z) - field.heightAt(x - 0.5, z)
          const hz = field.heightAt(x, z + 0.5) - field.heightAt(x, z - 0.5)
          up.set(-hx, 1, -hz).normalize()
          axisX.set(Math.cos(yaw), 0, Math.sin(yaw))
          axisX.addScaledVector(up, -axisX.dot(up)).normalize()
          axisZ.crossVectors(axisX, up)
          values.push(
            axisX.x * scale, axisX.y * scale, axisX.z * scale, 0,
            up.x * scale, up.y * scale, up.z * scale, 0,
            axisZ.x * scale, axisZ.y * scale, axisZ.z * scale, 0,
            x, y, z, 1
          )
        }
      }
      if (values.length > 0) {
        out.set(r, new Float32Array(values))
        if (state.state === 'idle') {
          this.loadRule(state)
        }
      }
    }
    cell.instances = out
    cell.level = level
    this.dirty = true
  }

  private async loadRule(state: RuleState) {
    state.state = 'loading'
    const meshKeys = [...new Set(state.rule.meshes.filter((k): k is string => !!k))]
    const materialKey = state.rule.material!
    this.heldMeshes.push(...meshKeys)
    this.heldMaterials.push(materialKey)
    const [meshes, materials] = await Promise.all([this.resources.holdMeshes(meshKeys), this.resources.holdMaterials([materialKey])])
    if (this.disposed) {
      return
    }
    state.meshes = state.rule.meshes.map((k) => (k ? meshes.get(k) ?? null : null))
    const entry: MaterialEntry | null = materials.get(materialKey) ?? null
    state.material = entry?.material ?? null
    const first = state.meshes.findIndex((m) => !!m)
    if (state.material && first >= 0) {
      // Every LOD mesh has the same attribute layout, so one probe warms the instanced program for all.
      const probe = new THREE.InstancedMesh(this.geometry(state.rule.meshes[first]!, state.meshes[first]!), state.material, 1)
      probe.receiveShadow = true
      await this.resources.prepare([probe])
      if (this.disposed) {
        return
      }
    }
    state.state = state.material && first >= 0 ? 'ready' : 'failed'
    this.dirty = true
  }

  // --- batching --------------------------------------------------------------------------------

  private geometry(key: string, mesh: MeshData) {
    let geometry = this.geometries.get(key)
    if (geometry) {
      return geometry
    }
    geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    if (mesh.normals) {
      geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
    }
    const uv = new THREE.BufferAttribute(mesh.uv0 ?? new Float32Array(mesh.vertexCount * 2), 2)
    geometry.setAttribute('uv', uv)
    geometry.setAttribute('uv1', mesh.uv1 ? new THREE.BufferAttribute(mesh.uv1, 2) : uv)
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors8 ?? packColors(mesh), 4, true))
    const sub = mesh.submeshes[0] ?? { start: 0, count: mesh.indices.length }
    const indices = mesh.indices.subarray(sub.start, sub.start + sub.count)
    geometry.setIndex(new THREE.BufferAttribute(indices instanceof Uint16Array ? indices.slice() : (indices as Uint32Array).slice(), 1))
    if (!mesh.normals) {
      geometry.computeVertexNormals()
    }
    this.geometries.set(key, geometry)
    return geometry
  }

  /** mesh0 near, mesh1 in the middle rings, mesh2 at the edge; a missing one falls back to its neighbour. */
  private meshFor(state: RuleState, level: number): number {
    const wanted = level <= 1 ? 0 : level <= 3 ? 1 : 2
    for (const i of [wanted, wanted - 1, wanted + 1, wanted - 2, wanted + 2]) {
      if (i >= 0 && i < state.meshes.length && state.meshes[i]) {
        return i
      }
    }
    return -1
  }

  private rebuild() {
    const parts = new Map<string, { state: RuleState; mesh: number; parts: Float32Array[]; total: number }>()
    for (const cell of this.cells.values()) {
      for (const [r, matrices] of cell.instances) {
        const state = this.rules[r]
        if (state.state !== 'ready') continue
        const mesh = this.meshFor(state, cell.level)
        if (mesh < 0) continue
        const key = `${state.rule.meshes[mesh]}|${state.rule.material}`
        let entry = parts.get(key)
        if (!entry) {
          entry = { state, mesh, parts: [], total: 0 }
          parts.set(key, entry)
        }
        entry.parts.push(matrices)
        entry.total += matrices.length / 16
      }
    }
    let instances = 0
    for (const [key, entry] of parts) {
      let batch = this.batches.get(key)
      if (!batch) {
        const meshKey = entry.state.rule.meshes[entry.mesh]!
        batch = new GrassBatch(key, this.geometry(meshKey, entry.state.meshes[entry.mesh]!), entry.state.material!)
        this.batches.set(key, batch)
        this.group.add(batch.object)
      }
      batch.set(entry.parts, entry.total, this.group)
      instances += entry.total
    }
    for (const [key, batch] of this.batches) {
      if (!parts.has(key)) {
        batch.set([], 0, this.group)
      }
    }
    this.stats = { cells: this.cells.size, instances, batches: parts.size }
  }

  // --- streaming -------------------------------------------------------------------------------

  /** `timeLeft` is what is left of the frame's shared streaming budget (ms). */
  update(camera: THREE.Vector3, timeLeft: () => number) {
    if (this.disposed || this.rules.length === 0) {
      return
    }
    const now = performance.now()
    if (this.settings.enabled) {
      this.stream(camera, timeLeft)
    }
    if (this.dirty && now - this.lastRebuild > REBUILD_INTERVAL) {
      this.dirty = false
      this.lastRebuild = now
      this.rebuild()
    }
  }

  private stream(camera: THREE.Vector3, timeLeft: () => number) {
    const size = this.cellSize
    const range = this.distance
    const reach = range + size * 0.75
    const field = this.field
    // Drop cells that fell out of range.
    for (const [key, cell] of this.cells) {
      if (cell.center.distanceTo(camera) > reach + size) {
        this.cells.delete(key)
        this.dirty = true
      }
    }
    const ground = field.heightAt(camera.x, camera.z)
    if (camera.y - ground > reach) {
      return
    }
    // Cells within reach that are missing or at the wrong ring, nearest first.
    const work: { cell: Cell; level: number; d: number }[] = []
    const cx0 = Math.floor((camera.x - reach) / size)
    const cx1 = Math.floor((camera.x + reach) / size)
    const cz0 = Math.floor((camera.z - reach) / size)
    const cz1 = Math.floor((camera.z + reach) / size)
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = (cx + 32768) * 65536 + (cz + 32768)
        let cell = this.cells.get(key)
        const center = cell?.center ?? new THREE.Vector3((cx + 0.5) * size, 0, (cz + 0.5) * size)
        if (!cell) {
          center.y = field.heightAt(center.x, center.z)
        }
        const d = center.distanceTo(camera)
        if (d > reach) {
          continue
        }
        const level = Math.min(LODS - 1, Math.floor((LODS * Math.max(0, d - size * 0.35)) / range))
        if (!cell) {
          cell = { key, x: cx, z: cz, center, level: -1, instances: new Map() }
        }
        if (cell.level !== level) {
          work.push({ cell, level, d })
        }
      }
    }
    if (work.length === 0) {
      return
    }
    work.sort((a, b) => a.d - b.d)
    // Within the shared budget; after a few frames without, one cell anyway so grass never starves.
    let built = 0
    for (const item of work) {
      if (timeLeft() <= 0 && (built > 0 || this.waited < STARVE_FRAMES)) {
        break
      }
      this.generate(item.cell, item.level)
      this.cells.set(item.cell.key, item.cell)
      built++
    }
    this.waited = built === 0 ? this.waited + 1 : 0
  }

  dispose() {
    this.disposed = true
    for (const batch of this.batches.values()) {
      batch.dispose()
    }
    for (const geometry of this.geometries.values()) {
      geometry.dispose()
    }
    this.batches.clear()
    this.geometries.clear()
    this.cells.clear()
    this.group.clear()
    if (this.heldMeshes.length > 0) {
      this.resources.dropMeshes(this.heldMeshes)
    }
    if (this.heldMaterials.length > 0) {
      this.resources.dropMaterials(this.heldMaterials)
    }
  }
}
