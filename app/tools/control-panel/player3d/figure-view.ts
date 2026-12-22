import * as THREE from 'three'
import type { AssetClient } from '../../rust-files/client'
import type { FigureBone, FigureData } from '../../rust-files/figure'
import { createTexture, detectCaps, type GpuCaps } from '../../rust-files/render/gpu-textures'
import { createTerrainSharedUniforms, MaterialFactory } from '../../rust-files/render/material-factory'
import type { ClipData } from '../../rust-files/unity/clip'
import type { MeshData } from '../../rust-files/unity/mesh'

const TEXTURE_SIZE = 1024
/** Metres. What has to fit: a player with something tall on their head. */
const HEIGHT = 2.02
const WIDTH = 1.15
const MIDDLE = 0.97
const FIELD_OF_VIEW = 24
/** Radians the figure stands turned by at first. */
const START_TURN = 0.3
const TURN_SPEED = 0.009
/** How fast the figure turns by itself: the part of the way left after a second. */
const EASE = 0.004

/** A figure that is ready to be drawn. */
interface Figure {
  root: THREE.Group
  bones: THREE.Bone[]
  skeletons: THREE.Skeleton[]
  idle: ClipData | null
  materials: Set<string>
  meshes: Set<string>
}

/** Draws one player, standing around like in the game's inventory, on a see-through canvas. */
export class FigureView {
  private readonly renderer: THREE.WebGLRenderer
  private readonly caps: GpuCaps
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 30)
  /** Unity is left-handed: everything hangs under a root with Z mirrored. */
  private readonly stage = new THREE.Group()
  private readonly materials: MaterialFactory
  private readonly textures = new Map<string, { uses: number; loaded: Promise<THREE.Texture | null> }>()
  private readonly geometries = new Map<string, Promise<{ geometry: THREE.BufferGeometry; skin: MeshData['skin'] } | null>>()
  private readonly environment: THREE.WebGLRenderTarget
  isPaused = false
  /** Where the figure is turning to by itself. */
  private goal: number | null = null
  private figure: Figure | null = null
  /** Goes up with every figure asked for, so one that took longer can't replace a newer one. */
  private asked = 0
  private isDisposed = false
  private time = 0
  private last = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly client: AssetClient
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.caps = detectCaps(this.renderer)
    this.materials = new MaterialFactory((key, linear) => this.texture(key, linear), createTerrainSharedUniforms(), true, this.caps.maxTextures)

    this.environment = studio(this.renderer)
    this.scene.environment = this.environment.texture
    this.scene.environmentIntensity = 0.75
    this.stage.scale.z = -1
    this.stage.rotation.y = START_TURN
    this.scene.add(this.stage, ground(), ...lights())
    this.resize()
    this.renderer.setAnimationLoop((now) => this.draw(now))
  }

  /** Swaps in another figure once everything of it is there. False when a newer one was asked for meanwhile. */
  async show(data: FigureData, onProgress: (done: number, total: number) => void): Promise<boolean> {
    const current = ++this.asked
    const isStale = () => this.isDisposed || current !== this.asked
    let done = 0
    // Textures are only known once their materials are made, for which the models have to be there.
    const maps = new Set(data.parts.flatMap((x) => x.materials.flatMap((m) => Object.values(m?.data.textures ?? {}).map((t) => t.key)))).size
    const total = data.parts.length + maps
    const count = (most: number) => {
      if (!isStale()) {
        onProgress((done = Math.min(done + 1, most)), total)
      }
    }
    data.parts.forEach((x) => void this.geometry(x.mesh).then(() => count(data.parts.length)))
    const next = await this.build(data)
    if (!isStale()) {
      await Promise.all([...this.textures.values()].map((x) => x.loaded.then(() => count(total))))
      // Compiles in the background where the browser can.
      if (!isStale()) {
        await this.renderer.compileAsync(next.root, this.camera, this.scene).catch(() => {})
      }
    }
    if (isStale()) {
      next.skeletons.forEach((x) => x.dispose())
      return false
    }
    this.clear()
    this.figure = next
    if (next.idle) {
      pose(next.bones, next.idle, 0)
    }
    faceFront(next)
    this.stage.add(next.root)
    this.dropUnused(next)
    return true
  }

  /** Turns the figure to show its front or its back. */
  showSide(isBack: boolean) {
    const { y } = this.stage.rotation
    const side = isBack ? Math.PI - START_TURN : START_TURN
    // The nearest way round, wherever it was dragged to.
    this.goal = side + Math.round((y - side) / (Math.PI * 2)) * Math.PI * 2
  }

  turn(pixels: number) {
    this.goal = null
    this.stage.rotation.y += pixels * TURN_SPEED
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas
    if (width === 0 || height === 0) {
      return
    }
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    const half = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2))
    const distance = Math.max(HEIGHT / 2 / half, WIDTH / 2 / (half * this.camera.aspect))
    this.camera.position.set(0, MIDDLE + 0.12, distance)
    this.camera.lookAt(0, MIDDLE, 0)
  }

  dispose() {
    this.isDisposed = true
    this.renderer.setAnimationLoop(null)
    this.clear()
    this.materials.dispose()
    for (const { loaded } of this.textures.values()) {
      void loaded.then((x) => x?.dispose())
    }
    for (const pending of this.geometries.values()) {
      void pending.then((x) => x?.geometry.dispose())
    }
    this.environment.dispose()
    this.renderer.dispose()
    // Browsers only allow a few at a time, and wait long before they clean up.
    this.renderer.forceContextLoss()
  }

  private draw(now: number) {
    // After a pause, as when the tab was in the back, it goes on where it was.
    this.time += this.isPaused ? 0 : Math.min((now - this.last) / 1000, 0.1)
    const seconds = Math.min((now - this.last) / 1000, 0.1)
    this.last = now
    if (this.goal !== null) {
      this.stage.rotation.y = this.goal + (this.stage.rotation.y - this.goal) * EASE ** seconds
    }
    if (!this.figure) {
      return
    }
    const { bones, idle } = this.figure
    if (idle) {
      pose(bones, idle, this.time % idle.duration)
    }
    this.renderer.render(this.scene, this.camera)
  }

  private clear() {
    if (this.figure) {
      this.stage.remove(this.figure.root)
      this.figure.skeletons.forEach((x) => x.dispose())
      this.figure = null
    }
  }

  // ---------- Putting it together ----------

  private async build(data: FigureData): Promise<Figure> {
    const meshes = await Promise.all(data.parts.map((x) => this.geometry(x.mesh)))
    const root = new THREE.Group()
    const bones = data.bones.map(toBone)
    data.bones.forEach(({ parent }, i) => (parent < 0 ? root : bones[parent]).add(bones[i]))
    const figure: Figure = { root, bones, skeletons: [], idle: data.idle, materials: new Set(), meshes: new Set() }

    data.parts.forEach((part, i) => {
      const loaded = meshes[i]
      if (!loaded || this.isDisposed) {
        return
      }
      const { geometry, skin } = loaded
      const drawn = part.materials.map((x) => {
        const entry = x && this.materials.get(x.id, x.data)
        if (entry) {
          figure.materials.add(x.id)
        }
        return entry?.material ?? HIDDEN
      })
      if (drawn.every((x) => x === HIDDEN)) {
        return
      }
      // Submeshes without a material of their own aren't drawn.
      while (drawn.length < geometry.groups.length) {
        drawn.push(HIDDEN)
      }
      figure.meshes.add(part.mesh)

      let mesh: THREE.Mesh
      if (skin && part.bones.length * 16 >= skin.bindPoses.length) {
        const inverses = part.bones.map((_, bone) => new THREE.Matrix4().fromArray(skin.bindPoses, bone * 16))
        const skeleton = new THREE.Skeleton(
          part.bones.map((x) => bones[x]),
          inverses
        )
        const skinned = new THREE.SkinnedMesh(geometry, drawn)
        skinned.bind(skeleton, new THREE.Matrix4())
        figure.skeletons.push(skeleton)
        root.add(skinned)
        mesh = skinned
      } else {
        mesh = new THREE.Mesh(geometry, drawn)
        bones[part.bones[0]].add(mesh)
      }
      mesh.name = part.name
      mesh.frustumCulled = false
      mesh.castShadow = part.castsShadow
      mesh.receiveShadow = true
    })
    return figure
  }

  private geometry(key: string) {
    let pending = this.geometries.get(key)
    if (!pending) {
      pending = this.client.mesh(key).then(
        (mesh) => mesh && { geometry: toGeometry(mesh), skin: mesh.skin },
        () => null
      )
      this.geometries.set(key, pending)
    }
    return pending
  }

  private texture(key: string, linear: boolean) {
    const id = `${key}|${linear}`
    let entry = this.textures.get(id)
    if (!entry) {
      const loaded = this.client.texture(key, TEXTURE_SIZE).then(
        (data) => data && createTexture(data, this.caps, { linear }),
        () => null
      )
      entry = { uses: 0, loaded }
      this.textures.set(id, entry)
    }
    entry.uses++
    return entry.loaded
  }

  /** Lets go of what only the figures before this one used. */
  private dropUnused(figure: Figure) {
    for (const key of this.materials.keys()) {
      if (figure.materials.has(key)) {
        continue
      }
      for (const [texture, linear] of this.materials.release(key)) {
        const id = `${texture}|${linear}`
        const entry = this.textures.get(id)
        if (entry && --entry.uses === 0) {
          this.textures.delete(id)
          void entry.loaded.then((x) => x?.dispose())
        }
      }
    }
    for (const [key, pending] of this.geometries) {
      if (!figure.meshes.has(key)) {
        this.geometries.delete(key)
        void pending.then((x) => x?.geometry.dispose())
      }
    }
  }
}

const HIDDEN = new THREE.MeshBasicMaterial({ visible: false })

function toBone({ name, position, rotation, scale }: FigureBone) {
  const bone = new THREE.Bone()
  bone.name = name
  bone.position.fromArray(position)
  bone.quaternion.fromArray(rotation)
  bone.scale.fromArray(scale)
  return bone
}

function toGeometry(mesh: MeshData) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  if (mesh.normals) {
    geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
  } else {
    geometry.computeVertexNormals()
  }
  if (mesh.uv0) {
    geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uv0, 2))
  }
  if (mesh.uv1) {
    geometry.setAttribute('uv1', new THREE.BufferAttribute(mesh.uv1, 2))
  }
  if (mesh.colors8) {
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colors8, 4, true))
  }
  if (mesh.skin) {
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(mesh.skin.indices, 4))
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(mesh.skin.weights, 4))
    if (mesh.skin.uv2) {
      geometry.setAttribute('uv2', new THREE.BufferAttribute(mesh.skin.uv2, 2))
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
  mesh.submeshes.forEach((x, i) => geometry.addGroup(x.start, x.count, i))
  return geometry
}

/** Clips can turn the player any way and stand them anywhere. This has them in the middle, facing Unity's -Z, where the camera is. */
function faceFront({ root, bones }: Figure) {
  root.updateMatrixWorld(true)
  const at = (name: string) => bones.find((x) => x.name === name)?.getWorldPosition(new THREE.Vector3())
  const [left, right, middle] = [at('l_hip'), at('r_hip'), at('pelvis')]
  if (left && right && middle) {
    const across = right.sub(left)
    root.rotation.y = Math.atan2(across.z, across.x) + Math.PI
    root.position.set(-middle.x, 0, -middle.z).applyAxisAngle(root.up, root.rotation.y)
  }
}

const from = new THREE.Quaternion()
const to = new THREE.Quaternion()

/** Puts the bones where the clip has them at a time. */
function pose(bones: THREE.Bone[], clip: ClipData, time: number) {
  const at = (time / clip.duration) * (clip.samples - 1)
  const first = Math.min(Math.floor(at), clip.samples - 2)
  const part = at - first
  for (const { path, kind, values } of clip.tracks) {
    const bone = bones[path]
    if (kind === 'rotation') {
      from.fromArray(values, first * 4)
      to.fromArray(values, first * 4 + 4)
      bone.quaternion.copy(from).slerp(to, part).normalize()
    } else {
      const i = first * 3
      bone[kind].set(values[i] + (values[i + 3] - values[i]) * part, values[i + 1] + (values[i + 4] - values[i + 1]) * part, values[i + 2] + (values[i + 5] - values[i + 2]) * part)
    }
  }
}

/** Only the shadow on it shows. */
function ground() {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1.4, 32), new THREE.ShadowMaterial({ opacity: 0.45 }))
  mesh.rotation.x = -Math.PI / 2
  mesh.receiveShadow = true
  return mesh
}

function lights() {
  const key = new THREE.DirectionalLight(0xfff1df, 2.6)
  key.position.set(-1.6, 3.2, 3)
  key.target.position.set(0, 1, 0)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.radius = 3
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.008
  Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.5, far: 8 })
  // From behind, so dark clothes stand out from a dark page.
  const rim = new THREE.DirectionalLight(0xbfd6ff, 2.2)
  rim.position.set(2.4, 2.2, -2.6)
  rim.target.position.set(0, 1, 0)
  return [key, key.target, rim, rim.target]
}

/** What metal reflects: a dim room with a big soft light above and one on each side. */
function studio(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene()
  const box = new THREE.BoxGeometry()
  const add = (color: THREE.ColorRepresentation, strength: number, position: [number, number, number], size: [number, number, number], side: THREE.Side = THREE.FrontSide) => {
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side }))
    mesh.position.set(...position)
    mesh.scale.set(...size)
    room.add(mesh)
  }
  add(0x8f8b86, 0.8, [0, 0, 0], [12, 12, 12], THREE.BackSide)
  add(0x3a342e, 0.6, [0, -5.5, 0], [11, 0.5, 11])
  add(0xffffff, 7, [0, 5.6, 1], [6, 0.2, 4])
  add(0xffe9d0, 5, [-5.6, 1.5, 2], [0.2, 4, 2.5])
  add(0xcfe0ff, 5, [5.6, 1.5, -1], [0.2, 4, 2.5])
  const generator = new THREE.PMREMGenerator(renderer)
  const target = generator.fromScene(room, 0.03)
  generator.dispose()
  room.traverse((x) => x instanceof THREE.Mesh && x.material.dispose())
  box.dispose()
  return target
}
