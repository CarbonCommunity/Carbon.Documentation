import * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'
import type { AssetClient } from '../../rust-files/client'
import { ModelAssets } from '../../rust-files/render/model-assets'
import { ParticleLook } from '../../rust-files/render/particle-look'
import { ParticleEffect, type ShapeMesh } from '../../rust-files/render/particles'

/** Effects farther away than this don't play (m). */
const RANGE = 160
/** The most that play at once. The closest go first. */
const MOST = 24
/** How often the closest are looked for (ms). */
const LOOK_EVERY = 300
/** Between one round of an effect and the next (s). */
const PAUSE = 0.6
/** A slow frame doesn't make things jump (s). */
const MAX_FRAME = 0.1
const TEXTURE_SIZE = 512
/** How bright the sun and the sky are together at noon. */
const NOON = 7
const brightness = ({ r, g, b }: THREE.Color) => r * 0.2126 + g * 0.7152 + b * 0.0722

/** One prefab's particles. All places it stands at show the same ones. */
class Playing {
  private readonly copies = new Map<THREE.Object3D, THREE.Mesh[]>()
  private rested = 0

  constructor(
    private readonly particles: ParticleEffect,
    private readonly looks: ParticleLook[]
  ) {}

  get isUsed() {
    return this.copies.size > 0
  }

  copy() {
    const root = new THREE.Group()
    root.matrixAutoUpdate = false
    const meshes = this.looks.map(({ mesh }) => {
      const own = new THREE.Mesh(mesh.geometry, mesh.material)
      own.frustumCulled = false
      own.renderOrder = mesh.renderOrder
      own.matrixAutoUpdate = false
      return own
    })
    root.add(...meshes)
    this.copies.set(root, meshes)
    return root
  }

  drop(root: THREE.Object3D) {
    root.removeFromParent()
    this.copies.delete(root)
  }

  advance(seconds: number, camera: THREE.Vector3, daylight: number) {
    this.particles.advance(seconds)
    if (this.particles.isFinished) {
      this.rested += seconds
      if (this.rested > PAUSE) {
        this.rested = 0
        this.particles.restart()
      }
    }
    // What is in front of what goes by the closest one.
    let eye: THREE.Vector3 | null = null
    let near = Infinity
    for (const root of this.copies.keys()) {
      const far = SPOT.setFromMatrixPosition(root.matrixWorld).distanceToSquared(camera)
      if (far < near && Math.abs(root.matrixWorld.determinant()) > 1e-9) [near, eye] = [far, root.worldToLocal(camera.clone())]
    }
    if (!eye) return
    for (const look of this.looks) look.update(eye, daylight)
    for (const meshes of this.copies.values()) meshes.forEach((x, i) => (x.visible = this.looks[i].mesh.visible))
  }

  dispose() {
    for (const root of [...this.copies.keys()]) this.drop(root)
    for (const look of this.looks) look.dispose()
  }
}

const SPOT = new THREE.Vector3()

export interface PlacedEffect {
  key: number
  path: string
  matrix: () => THREE.Matrix4
  position: readonly number[]
}

/** Smoke, sparks and dust of prefabs that are nothing else, like those named fx. */
export class EffectLayer {
  readonly group = new THREE.Group()
  private readonly assets: ModelAssets
  private readonly known = new Map<string, Promise<Playing | null>>()
  private readonly ready = new Map<string, Playing>()
  /** What plays where, by the key of the object. */
  private readonly shown = new Map<number, { path: string; root: THREE.Object3D }>()
  private looked = -Infinity
  private isGone = false

  constructor(
    private readonly client: AssetClient,
    private readonly scene: MapScene,
    private readonly onNews: () => void
  ) {
    this.group.name = 'Effects'
    this.assets = new ModelAssets(scene.renderer, client, TEXTURE_SIZE)
  }

  /** Whether there is something to see of it, as far as is known. */
  has(path: string) {
    return this.ready.has(path)
  }

  read(path: string) {
    let pending = this.known.get(path)
    if (!pending) {
      pending = this.load(path).catch(() => null)
      this.known.set(path, pending)
      void pending.then((x) => {
        if (!x) return
        if (this.isGone) return x.dispose()
        this.ready.set(path, x)
        this.looked = -Infinity
        this.onNews()
      })
    }
    return pending
  }

  private async load(path: string) {
    const data = await this.client.effect(path)
    const systems = data?.systems.filter((x) => x.look) ?? []
    if (!data || !systems.length) return null
    const meshKeys = new Set(data.systems.flatMap((x) => [x.look?.mesh, x.shape?.mesh].filter((m) => m != null)))
    const materialKeys = new Set(systems.map((x) => x.look!.material))
    const [meshes, materials] = await Promise.all([
      Promise.all([...meshKeys].map(async (key) => [key, await this.assets.mesh(key)] as const)).then((x) => new Map(x)),
      Promise.all([...materialKeys].map(async (key) => [key, await this.client.material(key).catch(() => null)] as const)).then((x) => new Map(x)),
    ])
    if (this.isGone) return null
    const particles = new ParticleEffect(data, new Map<string, ShapeMesh>([...meshes].flatMap(([key, x]) => (x ? [[key, x.data] as const] : []))))
    const looks = particles.systems.flatMap((system) => {
      const { look } = system.data
      const material = look && materials.get(look.material)
      const made = material && ParticleLook.make(system, material, look.mesh ? (meshes.get(look.mesh) ?? null) : null, (key, linear) => this.assets.loose(key, linear))
      return made ? [made] : []
    })
    await Promise.all(looks.flatMap((x) => x.loading))
    return looks.length ? new Playing(particles, looks) : null
  }

  /** One that can be moved around freely, like those of `Shapes`. */
  async hold(path: string): Promise<HeldShape | null> {
    const playing = await this.read(path)
    if (!playing || this.isGone) return null
    const object = playing.copy()
    return { object, casters: [], place: () => {}, release: () => playing.drop(object) }
  }

  /** Call when something else is placed than before. */
  change() {
    this.looked = -Infinity
  }

  /** Call every frame. */
  update(seconds: number, placed: () => Iterable<PlacedEffect>) {
    const now = performance.now()
    if (this.ready.size && now - this.looked > LOOK_EVERY) {
      this.looked = now
      this.choose(placed())
    }
    const { sunColor, ambient } = this.scene.environment.volumetricInput
    const daylight = Math.min(1, Math.max(0.03, (brightness(sunColor) + brightness(ambient)) / NOON))
    for (const playing of this.ready.values()) if (playing.isUsed) playing.advance(Math.min(seconds, MAX_FRAME), this.scene.camera.position, daylight)
  }

  private choose(placed: Iterable<PlacedEffect>) {
    const { x, y, z } = this.scene.camera.position
    const close: { far: number; one: PlacedEffect }[] = []
    for (const one of placed) {
      const far = Math.hypot(one.position[0] - x, one.position[1] - y, one.position[2] + z)
      if (far < RANGE) close.push({ far, one })
    }
    close.sort((a, b) => a.far - b.far)
    const wanted = new Map(close.slice(0, MOST).map(({ one }) => [one.key, one]))
    for (const [key, { path, root }] of this.shown) {
      if (wanted.get(key)?.path === path) continue
      this.ready.get(path)?.drop(root)
      this.shown.delete(key)
    }
    for (const [key, { path, matrix }] of wanted) {
      let own = this.shown.get(key)
      if (!own) {
        own = { path, root: this.ready.get(path)!.copy() }
        this.shown.set(key, own)
        this.group.add(own.root)
      }
      own.root.matrix.copy(matrix())
      own.root.matrixWorldNeedsUpdate = true
    }
  }

  dispose() {
    this.isGone = true
    for (const x of this.ready.values()) x.dispose()
    this.ready.clear()
    this.shown.clear()
    this.assets.dispose()
    this.group.removeFromParent()
  }
}
