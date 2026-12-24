import * as THREE from 'three'
import type { PropLoader } from './prop-loader'
import type { AssetClient } from '../../../rust-files/client'
import { type MeshData, packColors } from '../../../rust-files/unity/mesh'
import { Rig } from '../../../rust-files/render/rig'
import type { RenderItem } from '../../../rust-files/unity/scene-extract'

/** Bigger prefabs are only known by the middles of their parts. */
const MANY = 260
/** A held copy of a prefab draws no more parts than this. */
const MOST_PARTS = 500
/** More copies than this are drawn with less detail. */
const FINE_COPIES = 60

export interface Shape {
  box: THREE.Box3
  /** Parts to test a click against. Empty for whole monuments. */
  parts: { matrix: THREE.Matrix4; mesh: MeshData }[]
}

export interface HeldShape {
  object: THREE.Group
  place: (index: number, at: THREE.Matrix4) => void
  release: () => void
}

/** One level of everything in a prefab: the finest or the coarsest. */
function shownItems(items: RenderItem[], isCoarse: boolean): RenderItem[] {
  const chains = new Map<number, number>()
  const shown = items.filter((x) => x.lodLevel < 100 && !x.isGlow)
  for (const { lodChain, lodLevel } of shown) {
    if (lodChain < 0) continue
    const best = chains.get(lodChain)
    if (best === undefined || (isCoarse ? lodLevel > best : lodLevel < best)) chains.set(lodChain, lodLevel)
  }
  return shown.filter((x) => x.lodChain < 0 || chains.get(x.lodChain) === x.lodLevel)
}

/** The attributes the map's materials read, with a group for each submesh. */
export function toGeometry(mesh: MeshData) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  if (mesh.normals) geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
  const uv = new THREE.BufferAttribute(mesh.uv0 ?? new Float32Array(mesh.vertexCount * 2), 2)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('uv1', mesh.uv1 ? new THREE.BufferAttribute(mesh.uv1, 2) : uv)
  geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors8 ?? packColors(mesh), 4, true))
  if (mesh.skin) {
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(mesh.skin.indices, 4))
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(mesh.skin.weights, 4))
    if (mesh.skin.uv2) geometry.setAttribute('uv2', new THREE.BufferAttribute(mesh.skin.uv2, 2))
  }
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
  mesh.submeshes.forEach((x, i) => geometry.addGroup(x.start, x.count, i))
  if (!mesh.normals) geometry.computeVertexNormals()
  return geometry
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
    return shownItems((await this.client.prefab(path))?.items ?? [], isCoarse)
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

  /** How far a prefab reaches from its own middle to the sides. Null until it was read. */
  reachOf(path: string) {
    const shape = this.known.get(path)
    if (!shape) return shape === null ? 0 : null
    const { min, max } = shape.box
    return Math.hypot(Math.max(-min.x, max.x), Math.max(-min.y, max.y), Math.max(-min.z, max.z))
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
    geometry = toGeometry(mesh)
    this.geometries.set(key, geometry)
    return geometry
  }

  /**
   * Copies of a prefab that can be moved around freely, `count` of them drawn in one go. Give them back with `release`.
   * One is moved by the matrix of the object, more of them each by `place`.
   */
  async hold(path: string, count = 1): Promise<HeldShape | null> {
    const loader = this.loader()
    if (!loader) return null
    let items = await this.items(path, count > FINE_COPIES)
    if (items.length > MOST_PARTS) items = await this.items(path, true)
    // The parts that make up most of it.
    items = items.slice(0, MOST_PARTS)
    if (!items.length) return null
    const { parts, drop } = await this.holdParts(loader, items)
    const object = new THREE.Group()
    const copies: { part: THREE.InstancedMesh; matrix: THREE.Matrix4 }[] = []
    for (const { item, geometry, materials } of parts) {
      // Instanced even when it's one: the map draws them that way, so their shaders are there already.
      const part = new THREE.InstancedMesh(geometry, materials, count)
      const matrix = new THREE.Matrix4().fromArray(item.matrix)
      part.setMatrixAt(0, matrix)
      part.matrixAutoUpdate = false
      part.frustumCulled = false
      part.receiveShadow = true
      copies.push({ part, matrix })
      object.add(part)
    }
    object.matrixAutoUpdate = false
    const own = new THREE.Matrix4()
    const place = (index: number, at: THREE.Matrix4) => {
      for (const { part, matrix } of copies) {
        part.setMatrixAt(index, own.multiplyMatrices(at, matrix))
        part.instanceMatrix.needsUpdate = true
      }
    }
    const release = () => {
      object.removeFromParent()
      for (const { part } of copies) part.dispose()
      drop()
    }
    await loader.prepare(object.children)
    return { object, place, release }
  }

  private async holdParts(loader: PropLoader, items: RenderItem[]) {
    const meshKeys = [...new Set(items.map((x) => x.mesh))]
    const materialKeys = [...new Set(items.flatMap((x) => x.materials).filter((x): x is string => !!x))]
    const [meshes, materials] = await Promise.all([loader.holdMeshes(meshKeys), loader.holdMaterials(materialKeys)])
    const parts = items.flatMap((item) => {
      const mesh = meshes.get(item.mesh)
      if (!mesh) return []
      const list = mesh.submeshes.map((_, i) => materials.get(item.materials[Math.min(i, item.materials.length - 1)] ?? '')?.material)
      return list.some(Boolean) ? [{ item, mesh, geometry: this.geometry(item.mesh, mesh), materials: list.map((x) => x ?? NOTHING) }] : []
    })
    let isHeld = true
    const drop = () => {
      if (!isHeld) return
      isHeld = false
      loader.dropMeshes(meshKeys)
      loader.dropMaterials(materialKeys)
    }
    return { parts, drop }
  }

  /** The same, with bones for clips to move. */
  async holdRig(path: string): Promise<{ group: THREE.Group; rig: Rig; release: () => void } | null> {
    const loader = this.loader()
    const template = loader && (await this.client.prefab(path, true))
    if (!template?.nodes) return null
    const { parts, drop } = await this.holdParts(loader!, shownItems(template.items, false))
    const group = new THREE.Group()
    const rig = new Rig(template.nodes, group)
    const skeletons: THREE.Skeleton[] = []
    for (const { item: { node, boneNodes, matrix, castShadows }, mesh: { skin }, geometry, materials } of parts) {
      let part: THREE.Mesh
      if (node !== undefined && skin && boneNodes && boneNodes.length * 16 >= skin.bindPoses.length) {
        const skinned = new THREE.SkinnedMesh(geometry, materials)
        const skeleton = new THREE.Skeleton(
          // Without its bone, that part follows the object the mesh is on.
          boneNodes.map((x) => rig.bones[x < 0 ? node : x]),
          boneNodes.map((_, i) => new THREE.Matrix4().fromArray(skin.bindPoses, i * 16))
        )
        // Before the group has a place of its own: the bones bring that along.
        skinned.bind(skeleton, new THREE.Matrix4())
        skeletons.push(skeleton)
        group.add((part = skinned))
      } else {
        part = new THREE.Mesh(geometry, materials)
        if (node !== undefined) rig.bones[node].add(part)
        else {
          part.matrixAutoUpdate = false
          part.matrix.fromArray(matrix)
          group.add(part)
        }
      }
      part.castShadow = castShadows
      part.receiveShadow = true
      part.frustumCulled = false
    }
    group.matrixAutoUpdate = false
    const release = () => {
      group.removeFromParent()
      for (const skeleton of skeletons) skeleton.dispose()
      drop()
    }
    await loader!.prepare(parts.length ? meshesOf(group) : [])
    return { group, rig, release }
  }

  dispose() {
    for (const geometry of this.geometries.values()) geometry.dispose()
  }
}

function meshesOf(group: THREE.Object3D) {
  const out: THREE.Object3D[] = []
  group.traverse((x) => (x as THREE.Mesh).isMesh && out.push(x))
  return out
}

const NOTHING = new THREE.MeshBasicMaterial({ visible: false })
