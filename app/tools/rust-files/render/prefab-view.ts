import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { AssetClient } from '../client'
import { HIDDEN, ModelAssets, TEXTURE_SIZE, type LoadedMesh } from './model-assets'
import { studio } from './studio'
import type { RenderItem } from '../unity/scene-extract'

const FIELD_OF_VIEW = 30
/** TerrainBiome.Temperate. Some prefabs look different in every biome. */
const TEMPERATE = 2
/** LOD levels from here on are stand-ins for whole monuments. */
const STAND_IN = 1000
/** For a model whose own material isn't in the game's files. */
const PLAIN = new THREE.MeshStandardMaterial({ color: 0xb8b4ae, roughness: 0.75 })
/** Stands for the ball a material is shown on, where a mesh of the game has its key. */
const BALL = 'ball'

/** A prefab and where it goes, in Unity's axes and angles. */
export interface PrefabPart {
  /** The first of these that is in the game's files is drawn. */
  paths: string[]
  position: [number, number, number]
  rotation: [number, number, number]
}

interface Model {
  root: THREE.Group
  /** Only for this model, unlike the ones it shares. */
  own: THREE.BufferGeometry[]
  materials: Set<string>
  meshes: Set<string>
}

export interface ViewOptions {
  /** For a view that isn't on the page, which has no size of its own. */
  size?: [width: number, height: number]
  textureSize?: number
  /** Prefabs with more different meshes than this count as having nothing to draw. */
  maxMeshes?: number
}

/** Metres. */
export type Size = [width: number, height: number, depth: number]

/** Draws prefabs the way the game does, to look at from all sides. It only draws when something changed. */
export class PrefabView {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 100)
  /** Unity is left-handed: everything hangs under a root with Z mirrored. */
  private readonly stage = new THREE.Group()
  private readonly sun = new THREE.DirectionalLight(0xfff1df, 2.8)
  private readonly rim = new THREE.DirectionalLight(0xbfd6ff, 1.4)
  private readonly ground = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: 0.4 }))
  private readonly environment: THREE.WebGLRenderTarget
  private readonly assets: ModelAssets
  private readonly controls: OrbitControls
  private model: Model | null = null
  private readonly bounds = new THREE.Sphere(new THREE.Vector3(), 1)
  /** Goes up with everything asked for, so what took longer can't replace something newer. */
  private asked = 0
  private isDisposed = false
  private ball: LoadedMesh | null = null

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly client: AssetClient,
    private readonly options: ViewOptions = {}
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.shadowMap.enabled = true
    this.assets = new ModelAssets(this.renderer, client, options.textureSize ?? TEXTURE_SIZE)
    this.environment = studio(this.renderer)
    this.scene.environment = this.environment.texture
    this.scene.environmentIntensity = 0.85

    this.stage.scale.z = -1
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.radius = 3
    this.ground.rotation.x = -Math.PI / 2
    this.ground.receiveShadow = true
    this.scene.add(this.stage, this.ground, this.sun, this.sun.target, this.rim, this.rim.target)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enablePan = false
    this.controls.addEventListener('change', () => this.draw())
    this.resize()
  }

  /**
   * Swaps in other prefabs once everything of them is there. Null when there is nothing to draw in them,
   * and undefined when something newer was asked for meanwhile.
   */
  async show(parts: PrefabPart[], onProgress: (done: number, total: number) => void): Promise<Size | null | undefined> {
    const current = ++this.asked
    const isStale = () => this.isDisposed || current !== this.asked
    const templates = await Promise.all(parts.map((x) => this.template(x.paths)))
    if (isStale()) {
      return undefined
    }
    const items = templates.flatMap((x, i) => {
      const place = placeOf(parts[i])
      return finest(x?.items ?? []).map((item) => ({ item, place }))
    })
    const isModel = parts.every((x) => x.paths.every((path) => !path.toLowerCase().endsWith('.prefab')))
    return this.present(current, items, onProgress, isModel ? PLAIN : HIDDEN)
  }

  /** A material on a ball. Null when it is one that can't be drawn. */
  async showMaterial(key: string, onProgress: (done: number, total: number) => void = () => {}): Promise<Size | null | undefined> {
    const item: RenderItem = { ...BALL_ITEM, materials: [key] }
    return this.present(++this.asked, [{ item, place: new THREE.Matrix4() }], onProgress)
  }

  private async present(current: number, items: { item: RenderItem; place: THREE.Matrix4 }[], onProgress: (done: number, total: number) => void, missing: THREE.Material = HIDDEN): Promise<Size | null | undefined> {
    const isStale = () => this.isDisposed || current !== this.asked
    const meshKeys = new Set(items.map((x) => x.item.mesh))
    if (items.length === 0 || meshKeys.size > (this.options.maxMeshes ?? Infinity)) {
      this.clear()
      this.draw()
      return null
    }

    const materialKeys = new Set(items.flatMap((x) => x.item.materials.filter((m) => m !== null)))
    let done = 0
    let total = meshKeys.size + materialKeys.size
    const count = <T>(pending: Promise<T>) =>
      pending.then((x) => {
        if (!isStale()) {
          onProgress(++done, total)
        }
        return x
      })
    const [meshes, materials] = await Promise.all([
      Promise.all([...meshKeys].map(async (key) => [key, await count(key === BALL ? Promise.resolve((this.ball ??= ball())) : this.assets.mesh(key))] as const)),
      Promise.all([...materialKeys].map(async (key) => [key, await count(this.client.material(key).catch(() => null))] as const)),
    ])
    if (isStale()) {
      return undefined
    }
    const drawn = new Map(materials.map(([key, data]) => [key, data ? this.assets.material(key, data) : missing]))
    const next = build(items, new Map(meshes), drawn, missing)

    const textures = this.assets.loadingTextures
    total += textures.length
    await Promise.all(textures.map(count))
    if (!isStale()) {
      // Compiles in the background where the browser can.
      await this.renderer.compileAsync(next.root, this.camera, this.scene).catch(() => {})
    }
    if (isStale()) {
      next.own.forEach((x) => x.dispose())
      return undefined
    }
    this.clear()
    this.model = next
    this.stage.add(next.root)
    this.assets.keepOnly(next)
    const size = this.aim()
    this.draw()
    return size
  }

  private async template(paths: string[]) {
    for (const path of paths) {
      const template = await this.client.prefab(path, true)
      if (template?.items.length) {
        return template
      }
    }
    return null
  }

  /** Has all of it in view and the light around it. Null when none of it can be seen. */
  private aim(): Size | null {
    this.stage.updateMatrixWorld(true)
    const box = new THREE.Box3()
    this.model!.root.traverse((x) => {
      if (x instanceof THREE.Mesh && (x.material as THREE.Material[]).some((m) => m !== HIDDEN)) {
        box.expandByObject(x)
      }
    })
    if (box.isEmpty()) {
      return null
    }
    const size = box.getSize(new THREE.Vector3())
    box.getBoundingSphere(this.bounds)
    const { center, radius } = this.bounds

    this.ground.position.set(center.x, box.min.y - radius * 0.002, center.z)
    this.ground.scale.setScalar(radius * 3)
    this.sun.position.set(0.9, 1.7, -1.3).multiplyScalar(radius * 1.6).add(center)
    this.sun.target.position.copy(center)
    this.rim.position.set(-1.4, 0.9, 1.5).multiplyScalar(radius * 1.6).add(center)
    this.rim.target.position.copy(center)
    const reach = radius * 1.3
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: radius * 0.1, far: radius * 7 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.normalBias = radius * 0.006

    this.controls.target.copy(center)
    // Fronts face the other way than in three.js.
    this.camera.position.set(-0.75, 0.45, -1).setLength(this.distance()).add(center)
    this.fitCamera()
    return size.toArray() as Size
  }

  /** From where all of it fits. */
  private distance() {
    const half = THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2)
    return (this.bounds.radius * 1.02) / Math.sin(Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect)))
  }

  private fitCamera() {
    const distance = this.distance()
    this.controls.minDistance = distance * 0.25
    this.controls.maxDistance = distance * 1.8
    this.camera.near = distance * 0.02
    this.camera.far = distance * 6
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  /** For the keyboard. Radians. */
  turn(angle: number) {
    const { target } = this.controls
    this.camera.position.sub(target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle).add(target)
    this.controls.update()
  }

  /** What is on screen as a picture. */
  picture(): Promise<Blob | null> {
    this.draw()
    return new Promise((resolve) => this.canvas.toBlob(resolve, 'image/webp', 0.86))
  }

  resize() {
    const [width, height] = this.options.size ?? [this.canvas.clientWidth, this.canvas.clientHeight]
    if (width === 0 || height === 0) {
      return
    }
    this.renderer.setPixelRatio(this.options.size ? 1 : Math.min(devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.fitCamera()
    this.draw()
  }

  private draw() {
    if (!this.isDisposed) {
      this.renderer.render(this.scene, this.camera)
    }
  }

  private clear() {
    if (this.model) {
      this.stage.remove(this.model.root)
      this.model.own.forEach((x) => x.dispose())
      this.model = null
    }
  }

  dispose() {
    this.isDisposed = true
    this.controls.dispose()
    this.clear()
    this.assets.dispose()
    this.ball?.geometry.dispose()
    this.ground.geometry.dispose()
    this.ground.material.dispose()
    this.environment.dispose()
    this.renderer.dispose()
    // Browsers only allow a few at a time, and wait long before they clean up.
    this.renderer.forceContextLoss()
  }
}

const BALL_ITEM: RenderItem = {
  mesh: BALL,
  materials: [],
  matrix: new THREE.Matrix4().toArray(),
  lodMin: 0,
  lodMax: Infinity,
  lodLevel: 0,
  lodChain: -1,
  lodCenter: [0, 0, 0],
  biome: 0,
  biomeCenter: [0, 0, 0],
  castShadows: true,
}

/** With everything a mesh of the game has, for the shaders that ask for it. */
function ball(): LoadedMesh {
  const geometry = new THREE.SphereGeometry(0.5, 64, 48)
  const { uv, position } = geometry.attributes
  geometry.setAttribute('uv1', uv.clone())
  geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(position.count * 4).fill(255), 4, true))
  geometry.addGroup(0, geometry.index!.count, 0)
  return { geometry, data: { skin: null } as unknown as LoadedMesh['data'] }
}

/** Up close, in the temperate biome. */
function finest(items: RenderItem[]) {
  const nearest = new Map<number, number>()
  for (const { lodChain, lodLevel } of items) {
    nearest.set(lodChain, Math.min(lodLevel, nearest.get(lodChain) ?? Infinity))
  }
  return items.filter((x) => (x.lodChain < 0 || x.lodLevel === nearest.get(x.lodChain)) && x.lodLevel < STAND_IN && (x.biome === 0 || (x.biome & TEMPERATE) !== 0))
}

/** Unity turns around Z first, then X, then Y. */
function placeOf({ position, rotation }: PrefabPart) {
  const [x, y, z] = rotation.map(THREE.MathUtils.degToRad)
  return new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')), new THREE.Vector3(1, 1, 1))
}

function build(items: { item: RenderItem; place: THREE.Matrix4 }[], meshes: Map<string, LoadedMesh | null>, materials: Map<string, THREE.Material | null>, missing: THREE.Material): Model {
  const model: Model = { root: new THREE.Group(), own: [], materials: new Set(), meshes: new Set() }
  for (const { item, place } of items) {
    const loaded = meshes.get(item.mesh)
    if (!loaded) {
      continue
    }
    const drawn = item.materials.map((key) => {
      const material = key ? materials.get(key) : missing
      if (key && material) {
        model.materials.add(key)
      }
      return material || HIDDEN
    })
    if (drawn.every((x) => x === HIDDEN)) {
      continue
    }
    // Submeshes without a material of their own aren't drawn.
    while (drawn.length < loaded.geometry.groups.length) {
      drawn.push(HIDDEN)
    }
    model.meshes.add(item.mesh)
    const { skin } = loaded.data
    const isPosed = skin && item.bones && item.bones.length * 16 >= skin.bindPoses.length
    const geometry = isPosed ? posed(loaded, item.bones!) : loaded.geometry
    if (isPosed) {
      model.own.push(geometry)
    }
    const mesh = new THREE.Mesh(geometry, drawn)
    mesh.matrixAutoUpdate = false
    mesh.matrix.copy(place)
    // The bones already have what is posed where it belongs.
    if (!isPosed) {
      mesh.matrix.multiply(new THREE.Matrix4().fromArray(item.matrix))
    }
    mesh.castShadow = item.castShadows
    mesh.receiveShadow = true
    model.root.add(mesh)
  }
  return model
}

/** The mesh the way its bones stand in the prefab. */
function posed({ geometry, data }: LoadedMesh, bones: number[][]) {
  const { bindPoses, indices, weights } = data.skin!
  const matrices = bones.map((x, i) => new THREE.Matrix4().fromArray(x).multiply(new THREE.Matrix4().fromArray(bindPoses, i * 16)))
  const move = (source: THREE.BufferAttribute, isDirection: boolean) => {
    const out = new Float32Array(source.count * 3)
    const at = new THREE.Vector3()
    const moved = new THREE.Vector3()
    const sum = new THREE.Vector3()
    for (let v = 0; v < source.count; v++) {
      at.fromBufferAttribute(source, v)
      sum.set(0, 0, 0)
      for (let i = v * 4; i < v * 4 + 4; i++) {
        const matrix = weights[i] > 0 ? matrices[indices[i]] : undefined
        if (matrix) {
          moved.copy(at)
          sum.addScaledVector(isDirection ? moved.transformDirection(matrix) : moved.applyMatrix4(matrix), weights[i])
        }
      }
      ;(isDirection ? sum.normalize() : sum).toArray(out, v * 3)
    }
    return new THREE.BufferAttribute(out, 3)
  }
  const out = new THREE.BufferGeometry()
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (!name.startsWith('skin')) {
      out.setAttribute(name, attribute)
    }
  }
  out.setAttribute('position', move(geometry.attributes.position as THREE.BufferAttribute, false))
  out.setAttribute('normal', move(geometry.attributes.normal as THREE.BufferAttribute, true))
  out.setIndex(geometry.index)
  geometry.groups.forEach((x) => out.addGroup(x.start, x.count, x.materialIndex))
  return out
}
