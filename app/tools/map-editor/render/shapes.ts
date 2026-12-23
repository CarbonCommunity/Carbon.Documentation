import * as THREE from 'three'
import type { PropLoader } from '../../control-panel/map3d/render/prop-loader'
import type { AssetClient } from '../../rust-files/client'
import { type MeshData, packColors } from '../../rust-files/unity/mesh'
import type { RenderItem } from '../../rust-files/unity/scene-extract'

/** Bigger prefabs are only known by the middles of their parts. */
const MANY = 260
/** A held copy of a prefab draws no more parts than this. */
const MOST_PARTS = 500

export interface Shape {
  box: THREE.Box3
  /** Parts to test a click against. Empty for whole monuments. */
  parts: { matrix: THREE.Matrix4; mesh: MeshData }[]
}

/** How large prefabs are and what they look like, for selecting and moving them. */
export class Shapes {
  private readonly shapes = new Map<string, Promise<Shape | null>>()
  private readonly known = new Map<string, Shape | null>()
  private readonly geometries = new Map<string, THREE.BufferGeometry>()

  constructor(
    private readonly client: AssetClient,
    private readonly loader: () => PropLoader | null
  ) {}

  /** The finest level of everything in it. */
  private async items(path: string, isCoarse: boolean): Promise<RenderItem[]> {
    const template = await this.client.prefab(path)
    if (!template) return []
    const chains = new Map<number, number>()
    const shown = template.items.filter((x) => x.lodLevel < 100)
    for (const { lodChain, lodLevel } of shown) {
      if (lodChain < 0) continue
      const best = chains.get(lodChain)
      if (best === undefined || (isCoarse ? lodLevel > best : lodLevel < best)) chains.set(lodChain, lodLevel)
    }
    return shown.filter((x) => x.lodChain < 0 || chains.get(x.lodChain) === x.lodLevel)
  }

  of(path: string) {
    let pending = this.shapes.get(path)
    if (!pending) {
      pending = this.read(path).catch(() => null)
      this.shapes.set(path, pending)
      void pending.then((x) => this.known.set(path, x))
    }
    return pending
  }

  /** The same, if it was read before. */
  peek(path: string) {
    return this.known.get(path) ?? null
  }

  private async read(path: string): Promise<Shape | null> {
    const items = await this.items(path, false)
    if (!items.length) return null
    const box = new THREE.Box3()
    if (items.length > MANY) {
      const at = new THREE.Vector3()
      for (const { matrix } of items) box.expandByPoint(at.set(matrix[12], matrix[13], matrix[14]))
      return { box: box.expandByScalar(3), parts: [] }
    }
    const keys = [...new Set(items.map((x) => x.mesh))]
    const meshes = new Map(await Promise.all(keys.map(async (x) => [x, await this.client.mesh(x).catch(() => null)] as const)))
    const parts: Shape['parts'] = []
    const own = new THREE.Box3()
    for (const item of items) {
      const mesh = meshes.get(item.mesh)
      if (!mesh) continue
      const matrix = new THREE.Matrix4().fromArray(item.matrix)
      parts.push({ matrix, mesh })
      const center = new THREE.Vector3(...mesh.boundsCenter)
      const extent = new THREE.Vector3(...mesh.boundsExtent)
      box.union(own.set(center.clone().sub(extent), center.add(extent)).applyMatrix4(matrix))
    }
    return parts.length ? { box, parts } : null
  }

  private geometry(key: string, mesh: MeshData) {
    let geometry = this.geometries.get(key)
    if (geometry) return geometry
    geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    if (mesh.normals) geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
    const uv = new THREE.BufferAttribute(mesh.uv0 ?? new Float32Array(mesh.vertexCount * 2), 2)
    geometry.setAttribute('uv', uv)
    geometry.setAttribute('uv1', mesh.uv1 ? new THREE.BufferAttribute(mesh.uv1, 2) : uv)
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors8 ?? packColors(mesh), 4, true))
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
    mesh.submeshes.forEach((x, i) => geometry!.addGroup(x.start, x.count, i))
    if (!mesh.normals) geometry.computeVertexNormals()
    this.geometries.set(key, geometry)
    return geometry
  }

  /** A copy of a prefab that can be moved around freely. Give it back with `release`. */
  async hold(path: string): Promise<{ object: THREE.Group; release: () => void } | null> {
    const loader = this.loader()
    if (!loader) return null
    let items = await this.items(path, false)
    if (items.length > MOST_PARTS) items = await this.items(path, true)
    // The parts that make up most of it.
    items = items.slice(0, MOST_PARTS)
    if (!items.length) return null
    const meshKeys = [...new Set(items.map((x) => x.mesh))]
    const materialKeys = [...new Set(items.flatMap((x) => x.materials).filter((x): x is string => !!x))]
    const [meshes, materials] = await Promise.all([loader.holdMeshes(meshKeys), loader.holdMaterials(materialKeys)])
    const object = new THREE.Group()
    for (const item of items) {
      const mesh = meshes.get(item.mesh)
      if (!mesh) continue
      const list = mesh.submeshes.map((_, i) => materials.get(item.materials[Math.min(i, item.materials.length - 1)] ?? '')?.material)
      if (!list.some(Boolean)) continue
      const part = new THREE.Mesh(this.geometry(item.mesh, mesh), list.map((x) => x ?? NOTHING))
      part.matrixAutoUpdate = false
      part.matrix.fromArray(item.matrix)
      part.receiveShadow = true
      object.add(part)
    }
    object.matrixAutoUpdate = false
    let isHeld = true
    const release = () => {
      if (!isHeld) return
      isHeld = false
      object.removeFromParent()
      loader.dropMeshes(meshKeys)
      loader.dropMaterials(materialKeys)
    }
    await loader.prepare([object])
    return { object, release }
  }

  dispose() {
    for (const geometry of this.geometries.values()) geometry.dispose()
  }
}

const NOTHING = new THREE.MeshBasicMaterial({ visible: false })
