import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { Zone, ZoneKind } from '../../../rust-files/zones'

const COLORS: Record<ZoneKind, string> = {
  radiation: '#c6e03a',
  cold: '#7fc8ff',
  heat: '#ff8a3c',
  comfort: '#ffd27a',
  damage: '#ff4a3d',
  safe: '#54d17a',
  building: '#e0559a',
  wall: '#b9b4ab',
  light: '#7d8cff',
  water: '#36b7d6',
  ladder: '#d6b24a',
  ground: '#a5763f',
  other: '#ffffff',
}
/** Half the size up to which a click anywhere on a zone picks it. Larger ones are picked by their edges, or nothing in them could be. */
const SOLID = 25
/** How near to an edge a click has to be, as a part of its distance. */
const NEAR = 0.014

/** Zones worked on between looks at the time. */
const STEP = 64

const UNIT = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5))

interface Shown {
  key: number
  kind: ZoneKind
  matrix: THREE.Matrix4
  /** Null for a round one. */
  box: THREE.Box3 | null
  size: number
}

/** A zone, with what of it is the same wherever it is placed. */
interface Part {
  zone: Zone
  matrix: THREE.Matrix4
  box: THREE.Box3 | null
  /** Half its size at full scale. */
  size: number
  color: THREE.Color
}

interface Known {
  zones: Zone[]
  parts: Part[]
  box: THREE.Box3
}

/** Draws what a map has but nobody sees: triggers, invisible walls, and volumes, as clear shapes with their edges. */
export class ZoneLayer {
  readonly group = new THREE.Group()
  private readonly known = new Map<string, Known | null>()
  private readonly asked = new Map<string, Promise<Known | null>>()
  private readonly geometries = new Map<string, THREE.BufferGeometry>()
  private readonly materials = new Map<string, THREE.MeshBasicMaterial>()
  private shown: Shown[] = []
  /** Zones farther away than this aren't drawn, in meters from their edge. */
  private readonly range = { value: Infinity }

  constructor(
    private readonly client: AssetClient,
    private readonly onRead: () => void
  ) {
    this.group.name = 'Zones'
    this.geometries.set('box', new THREE.BoxGeometry(1, 1, 1))
    this.geometries.set('ball', new THREE.SphereGeometry(0.5, 32, 20))
    this.geometries.set('capsule', new THREE.CapsuleGeometry(0.5, 0.5, 8, 24).translate(0, 0.25, 0))
  }

  /** Reads what a prefab has. Null for one without any. `isWhole` for one that can be seen: then without its walls. */
  read(path: string, isWhole = false) {
    let pending = this.asked.get(path)
    if (!pending) {
      // Monuments take a while, so one after the other.
      pending = (isWhole ? this.last : Promise.resolve()).then(() => (this.isGone ? null : this.load(path, isWhole))).catch(() => null)
      if (isWhole) this.last = pending
      this.asked.set(path, pending)
      void pending.then((x) => {
        this.known.set(path, x)
        if (x) this.onRead()
      })
    }
    return pending
  }

  private last: Promise<unknown> = Promise.resolve()
  private isGone = false

  private async load(path: string, isWhole: boolean): Promise<Known | null> {
    const zones = await this.client.zones(path, isWhole)
    if (!zones.length) return null
    for (const { mesh } of zones) {
      if (!mesh || this.geometries.has(mesh)) continue
      const data = await this.client.mesh(mesh)
      const geometry = new THREE.BufferGeometry()
      if (data) {
        geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
        geometry.setIndex(new THREE.BufferAttribute(data.indices, 1))
      } else geometry.copy(this.geometries.get('box')!)
      this.geometries.set(mesh, geometry)
    }
    const box = new THREE.Box3()
    for (const zone of zones) box.union(this.boundsOf(zone).clone().applyMatrix4(new THREE.Matrix4().fromArray(zone.matrix)))
    const parts = zones.map((zone) => ({
      zone,
      matrix: new THREE.Matrix4().fromArray(zone.matrix),
      box: zone.shape === 'ball' ? null : zone.shape === 'box' ? UNIT : this.boundsOf(zone),
      size: zone.shape === 'mesh' ? this.boundsOf(zone).getSize(new THREE.Vector3()).length() / 2 : 0.5,
      color: new THREE.Color(COLORS[zone.kind]),
    }))
    return { zones, parts, box }
  }

  private geometryOf(zone: Zone) {
    return this.geometries.get(zone.mesh ?? zone.shape)!
  }

  private boundsOf(zone: Zone) {
    const geometry = this.geometryOf(zone)
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    return geometry.boundingBox!
  }

  has(path: string) {
    return !!this.known.get(path)
  }

  boxOf(path: string) {
    return this.known.get(path)?.box ?? null
  }

  private materialOf(zone: Zone) {
    const lines = zone.shape === 'mesh' ? '' : zone.shape === 'box' ? '1.0' : '4.0, 2.0'
    let material = this.materials.get(lines)
    if (!material) {
      material = new THREE.MeshBasicMaterial({ transparent: true, opacity: lines ? 0.1 : 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false })
      // Two passes make three.js look its programs up again for every draw of every frame.
      material.forceSinglePass = true
      if (lines) material.defines = { USE_UV: '' }
      material.onBeforeCompile = (shader) => {
        shader.uniforms.zoneRange = this.range
        shader.vertexShader = `uniform float zoneRange;\nvarying float vZoneShown;\n${shader.vertexShader}`.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          mat4 zonePlace = modelMatrix * instanceMatrix;
          float zoneSize = max( length( zonePlace[0] ), max( length( zonePlace[1] ), length( zonePlace[2] ) ) );
          float zoneFar = distance( zonePlace[3].xyz, cameraPosition ) - 0.5 * zoneSize;
          vZoneShown = 1.0 - smoothstep( zoneRange * 0.8, zoneRange, zoneFar );
          // Outside of the picture.
          if ( vZoneShown <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );`
        )
        shader.fragmentShader = `varying float vZoneShown;\n${shader.fragmentShader}`
        if (lines) {
          // Edges of the same width from near and far.
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `vec2 zoneAt = vUv * vec2( ${lines} );
            vec2 zoneFar = abs( fract( zoneAt - 0.5 ) - 0.5 ) / max( fwidth( zoneAt ), vec2( 1e-6 ) );
            diffuseColor.a = mix( diffuseColor.a, 0.9, 1.0 - smoothstep( 0.6, 1.6, min( zoneFar.x, zoneFar.y ) ) );
            #include <opaque_fragment>`
          )
        }
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a *= vZoneShown;\n#include <opaque_fragment>')
      }
      material.customProgramCacheKey = () => `zone ${lines}`
      this.materials.set(lines, material)
    }
    return material
  }

  private *build(items: { part: Part; matrix: THREE.Matrix4 }[]): Generator<void, THREE.InstancedMesh[]> {
    const sets = new Map<string, typeof items>()
    let n = 0
    for (const item of items) {
      const name = item.part.zone.mesh ?? item.part.zone.shape
      const set = sets.get(name)
      if (set) set.push(item)
      else sets.set(name, [item])
      if (++n % (STEP * 8) === 0) yield
    }
    const meshes: THREE.InstancedMesh[] = []
    for (const set of sets.values()) {
      const { zone } = set[0].part
      const mesh = new THREE.InstancedMesh(this.geometryOf(zone), this.materialOf(zone), set.length)
      for (const [i, { part, matrix }] of set.entries()) {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, part.color)
        if (++n % (STEP * 4) === 0) yield
      }
      mesh.frustumCulled = false
      mesh.renderOrder = 5
      meshes.push(mesh)
    }
    return meshes
  }

  setRange(meters: number) {
    this.range.value = meters
  }

  private clear() {
    for (const mesh of this.group.children) (mesh as THREE.InstancedMesh).dispose()
    this.group.clear()
  }

  /** Draws the zones of these objects, and nothing else, once it is through. What was there stays until then. */
  *set(objects: Iterable<{ key: number; path: string; matrix: THREE.Matrix4 }>): Generator<void, void> {
    const shown: Shown[] = []
    const items: { part: Part; matrix: THREE.Matrix4 }[] = []
    let n = 0
    for (const { key, path, matrix: place } of objects) {
      for (const part of this.known.get(path)?.parts ?? []) {
        const matrix = new THREE.Matrix4().multiplyMatrices(place, part.matrix)
        items.push({ part, matrix })
        shown.push({ key, kind: part.zone.kind, matrix, box: part.box, size: matrix.getMaxScaleOnAxis() * part.size })
        if (++n % STEP === 0) yield
      }
    }
    const meshes = yield* this.build(items)
    this.clear()
    this.shown = shown
    if (meshes.length) this.group.add(...meshes)
  }

  /** A copy that can be moved around freely, like those of `Shapes`. */
  async hold(path: string) {
    const known = await this.read(path)
    if (!known) return null
    const object = new THREE.Group()
    const building = this.build(known.parts.map((part) => ({ part, matrix: part.matrix })))
    let step = building.next()
    while (!step.done) step = building.next()
    const parts = step.value
    object.add(...parts)
    object.matrixAutoUpdate = false
    const release = () => {
      object.removeFromParent()
      parts.forEach((x) => x.dispose())
    }
    return { object, release }
  }

  /** The smallest one a ray meets before `reach`. In the map's space. */
  pick(ray: THREE.Ray, reach: number, hidden: ReadonlySet<number>) {
    if (!this.group.visible) return null
    const local = new THREE.Ray()
    const inverse = new THREE.Matrix4()
    const hit = new THREE.Vector3()
    const at = new THREE.Vector3()
    const ball = new THREE.Sphere(new THREE.Vector3(), 0.5)
    let best = Infinity
    let found: number | null = null
    for (const { key, matrix, box, size } of this.shown) {
      if (size >= best || hidden.has(key) || at.setFromMatrixPosition(matrix).distanceTo(ray.origin) - matrix.getMaxScaleOnAxis() / 2 > this.range.value * 0.9 || Math.abs(matrix.determinant()) < 1e-9) continue
      local.copy(ray).applyMatrix4(inverse.copy(matrix).invert())
      if (box ? box.containsPoint(local.origin) : ball.containsPoint(local.origin)) continue
      if (!(box ? local.intersectBox(box, hit) : local.intersectSphere(ball, hit))) continue
      const far = at.copy(hit).applyMatrix4(matrix).distanceTo(ray.origin)
      if (far > reach + 0.1 || (size > SOLID && !this.isAtEdge(hit, box, matrix, local, far * NEAR))) continue
      best = size
      found = key
    }
    return found
  }

  private isAtEdge(hit: THREE.Vector3, box: THREE.Box3 | null, matrix: THREE.Matrix4, ray: THREE.Ray, slack: number) {
    if (!box) return Math.abs(hit.clone().normalize().dot(ray.direction)) < 0.25
    const { elements: m } = matrix
    const from = [0, 1, 2].map((axis) => Math.min(Math.abs(hit.getComponent(axis) - box.min.getComponent(axis)), Math.abs(hit.getComponent(axis) - box.max.getComponent(axis))) * Math.hypot(m[axis * 4], m[axis * 4 + 1], m[axis * 4 + 2]))
    // On a face one of them is 0 anyway.
    return from.sort((a, b) => a - b)[1] < slack
  }

  dispose() {
    this.isGone = true
    this.clear()
    this.group.removeFromParent()
    for (const geometry of this.geometries.values()) geometry.dispose()
    for (const material of this.materials.values()) material.dispose()
  }
}
