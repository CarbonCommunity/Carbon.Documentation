import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { AssetClient } from '../client'
import type { EffectData } from '../effect'
import { splitSkin } from '../skin'
import { HIDDEN, ModelAssets, TEXTURE_SIZE, type LoadedMesh, type UsedAssets } from './model-assets'
import { ParticleLook } from './particle-look'
import { ParticleEffect, type ShapeMesh } from './particles'
import { Rig } from './rig'
import { studio } from './studio'
import type { ClipData } from '../unity/clip'
import type { RenderItem, RigNode } from '../unity/scene-extract'

const FIELD_OF_VIEW = 30
/** TerrainBiome.Temperate. Some prefabs look different in every biome. */
const TEMPERATE = 2
/** LOD levels from here on are stand-ins for whole monuments. */
const STAND_IN = 1000
/** For a model whose own material isn't in the game's files. */
const PLAIN = new THREE.MeshStandardMaterial({ color: 0xb8b4ae, roughness: 0.75 })
/** Stands for the ball a material is shown on, where a mesh of the game has its key. */
const BALL = 'ball'
/** Effects are looked at for this long to find out how big they get. */
const LOOK_AHEAD = 4
/** Between one round of an effect and the next. */
const PAUSE = 0.6
/** A slow frame doesn't make things jump. */
const MAX_FRAME = 0.1
/** Models photographed one after another often share meshes and textures, so those of the last few stay. */
const KEPT_MODELS = 8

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
  rig: Rig | null
  skeletons: THREE.Skeleton[]
}

/** The particles of a prefab, and what draws them. */
interface Effect {
  particles: ParticleEffect
  looks: ParticleLook[]
  root: THREE.Group
  /** When there is the most to see, in seconds. */
  peak: number
}

export interface ViewOptions {
  /** For a view that isn't on the page, which has no size of its own. */
  size?: [width: number, height: number]
  textureSize?: number
  /** Prefabs with more different meshes than this count as having nothing to draw. */
  maxMeshes?: number
}

export interface ShowOptions {
  /** Built out of moving parts, for a clip. Only the first prefab can have one. */
  isRigged?: boolean
  /** Particles to have in it. */
  effect?: EffectData | null | Promise<EffectData | null>
}

type Progress = (done: number, total: number) => void

interface PlacedItem {
  item: RenderItem
  place: THREE.Matrix4
}

interface PresentOptions<T> {
  isStale: () => boolean
  /** Runs right after the model is there, before another one can take its place. */
  finish: (size: Size | null) => T
  onProgress?: Progress
  missing?: THREE.Material
  nodes?: RigNode[]
  effect?: EffectData | null
}

/** What goes on while something plays. */
export interface PlaybackEvents {
  /** Seconds since the start. */
  onTime?: (time: number) => void
  /** It started from the beginning. */
  onStart?: () => void
  onEnd?: () => void
}

/** Metres. */
export type Size = [width: number, height: number, depth: number]

/** Browsers scroll the page with the middle button. */
const keepFromScrolling = (event: MouseEvent) => event.button === 1 && event.preventDefault()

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
  /** What the models that are still loading need. */
  private readonly loading = new Set<UsedAssets>()
  private readonly recent: UsedAssets[] = []
  private readonly programs = new Set<THREE.WebGLProgram>()
  private isDisposed = false
  private ball: LoadedMesh | null = null
  private effect: Effect | null = null
  private clip: ClipData | null = null
  private isPlaying = false
  private frame = 0
  private last = 0
  private time = 0
  speed = 1
  isLooping = true
  events: PlaybackEvents = {}

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly client: AssetClient,
    private readonly options: ViewOptions = {}
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    // Asking for them waits for each shader, which holds up the page.
    this.renderer.debug.checkShaderErrors = false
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
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN
    canvas.addEventListener('mousedown', keepFromScrolling)
    if (!options.size) {
      this.controls.addEventListener('change', () => this.draw())
    }
    this.resize()
  }

  /**
   * Swaps in other prefabs once everything of them is there. Null when there is nothing to draw in them,
   * and undefined when something newer was asked for meanwhile.
   */
  show(parts: PrefabPart[], onProgress: Progress, options: ShowOptions = {}): Promise<Size | null | undefined> {
    return this.load(parts, options, { isStale: this.staleness(), finish: (size) => size, onProgress })
  }

  /** A material on a ball. Null when it is one that can't be drawn. */
  showMaterial(key: string, onProgress?: Progress): Promise<Size | null | undefined> {
    return this.present(ballWith(key), { isStale: this.staleness(), finish: (size) => size, onProgress })
  }

  /** A picture of a prefab. Several can be asked for at once, and each is taken as soon as all of it is there. Null when there is nothing to see. */
  async photograph(parts: PrefabPart[], options: ShowOptions = {}): Promise<Blob | null> {
    return (await this.load(parts, options, this.snapshot())) ?? null
  }

  async photographMaterial(key: string): Promise<Blob | null> {
    return (await this.present(ballWith(key), this.snapshot())) ?? null
  }

  private snapshot(): PresentOptions<Promise<Blob | null> | null> {
    return { isStale: () => this.isDisposed, finish: (size) => size && this.picture() }
  }

  /** Tells whether something newer was asked for since. */
  private staleness() {
    const current = ++this.asked
    return () => this.isDisposed || current !== this.asked
  }

  private async load<T>(parts: PrefabPart[], { isRigged = false, effect = null }: ShowOptions, options: PresentOptions<T>): Promise<T | undefined> {
    const { isStale } = options
    const [effectData, ...templates] = await Promise.all([effect, ...parts.map((x) => this.template(x.paths))])
    if (isStale()) {
      return undefined
    }
    const items = templates.flatMap((x, i) => {
      const place = placeOf(parts[i])
      return finest(x?.items ?? []).map((item) => ({ item, place }))
    })
    const isModel = parts.every((x) => x.paths.every((path) => !splitSkin(path).name.toLowerCase().endsWith('.prefab')))
    return this.present(items, { ...options, missing: isModel ? PLAIN : HIDDEN, nodes: isRigged ? templates[0]?.nodes : undefined, effect: effectData })
  }

  private async present<T>(items: PlacedItem[], { isStale, finish, onProgress, missing = HIDDEN, nodes, effect: data }: PresentOptions<T>): Promise<T | undefined> {
    const meshKeys = new Set(items.map((x) => x.item.mesh))
    const systems = data?.systems.filter((x) => x.look) ?? []
    if ((items.length === 0 && systems.length === 0) || meshKeys.size > (this.options.maxMeshes ?? Infinity)) {
      if (!this.options.size) {
        this.clear()
        this.draw()
      }
      return finish(null)
    }

    const materialKeys = new Set(items.flatMap((x) => x.item.materials.filter((m) => m !== null)))
    const effectMeshes = new Set((data?.systems ?? []).flatMap((x) => [x.look?.mesh, x.shape?.mesh].filter((m) => m != null)))
    const effectMaterials = new Set(systems.map((x) => x.look!.material))
    const used: UsedAssets = { meshes: new Set([...meshKeys, ...effectMeshes]), materials: materialKeys }
    let done = 0
    let total = meshKeys.size + materialKeys.size + effectMeshes.size + effectMaterials.size
    const count = <T>(pending: Promise<T>) =>
      pending.then((x) => {
        if (!isStale()) {
          onProgress?.(++done, total)
        }
        return x
      })
    this.loading.add(used)
    try {
      const [meshes, materials, particleMeshes, particleMaterials] = await Promise.all([
        Promise.all([...meshKeys].map(async (key) => [key, await count(key === BALL ? Promise.resolve((this.ball ??= ball())) : this.assets.mesh(key))] as const)),
        Promise.all([...materialKeys].map(async (key) => [key, await count(this.client.material(key).catch(() => null))] as const)),
        Promise.all([...effectMeshes].map(async (key) => [key, await count(this.assets.mesh(key))] as const)),
        Promise.all([...effectMaterials].map(async (key) => [key, await count(this.client.material(key).catch(() => null))] as const)),
      ])
      if (isStale()) {
        return undefined
      }
      const drawn = new Map(materials.map(([key, data]) => [key, data ? this.assets.material(key, data) : missing]))
      const next = build(items, new Map(meshes), drawn, missing, nodes)
      const effect = data && systems.length ? this.buildEffect(data, new Map(particleMeshes), new Map(particleMaterials)) : null

      const textures = [...this.assets.texturesOf(materialKeys), ...(effect?.looks.flatMap((x) => x.loading) ?? [])]
      total += textures.length
      await Promise.all(textures.map((x) => count<unknown>(x)))
      if (!isStale()) {
        // Compiles in the background where the browser can.
        await this.renderer.compileAsync(next.root, this.camera, this.scene).catch(() => {})
      }
      if (isStale()) {
        letGo(next, effect)
        return undefined
      }
      this.keepPrograms()
      this.clear()
      this.model = next
      this.stage.add(next.root)
      this.assets.keepOnly([used, ...this.loading, ...this.recent])
      if (this.options.size) {
        this.recent.push(used)
        this.recent.splice(0, this.recent.length - KEPT_MODELS)
      }
      if (effect) {
        this.effect = effect
        this.stage.add(effect.root)
      }
      const size = this.aim()
      this.seekEffect(this.options.size ? (effect?.peak ?? 0) : 0)
      if (!this.options.size) {
        this.draw()
      }
      return finish(size)
    } finally {
      this.loading.delete(used)
    }
  }

  /** three.js throws a shader away with the last material that uses it, and the next model most likely needs it again. */
  private keepPrograms() {
    if (!this.options.size) {
      return
    }
    for (const program of this.renderer.info.programs ?? []) {
      if (!this.programs.has(program)) {
        this.programs.add(program)
        program.usedTimes++
      }
    }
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
    const box = new THREE.Box3()
    const { rig } = this.model!
    // A clip can reach further than the model does when it stands still.
    for (const part of rig && this.clip ? [0, 0.25, 0.5, 0.75] : [0]) {
      if (this.clip) {
        rig?.pose(part * this.clip.duration)
      }
      this.stage.updateMatrixWorld(true)
      this.model!.root.traverse((x) => {
        if (x instanceof THREE.Mesh && (x.material as THREE.Material[]).some((m) => m !== HIDDEN)) {
          if (x instanceof THREE.SkinnedMesh) {
            x.skeleton.update()
            x.computeBoundingBox()
          }
          box.expandByObject(x)
        }
      })
    }
    rig?.pose(this.time)
    if (this.effect) {
      box.union(this.reachOf(this.effect).applyMatrix4(this.stage.matrixWorld))
    }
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
    // Dragged further than this, the model would be out of sight.
    this.controls.cursor.copy(center)
    this.controls.maxTargetRadius = radius * 1.2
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

  // ---------- Playing ----------

  private buildEffect(data: EffectData, meshes: Map<string, LoadedMesh | null>, materials: Map<string, Parameters<typeof ParticleLook.make>[1] | null>): Effect {
    const shapes = new Map<string, ShapeMesh>([...meshes].flatMap(([key, x]) => (x ? [[key, x.data] as const] : [])))
    const particles = new ParticleEffect(data, shapes)
    const loaded = new Map<string, Promise<THREE.Texture | null>>()
    const load = (key: string, linear: boolean) => {
      const id = `${key}|${linear}`
      const pending = loaded.get(id) ?? this.assets.loose(key, linear)
      loaded.set(id, pending)
      return pending
    }
    const root = new THREE.Group()
    const looks = particles.systems.flatMap((system) => {
      const { look } = system.data
      const material = look && materials.get(look.material)
      const made = material && ParticleLook.make(system, material, look.mesh ? (meshes.get(look.mesh) ?? null) : null, load)
      return made ? [made] : []
    })
    looks.forEach((x) => root.add(x.mesh))
    return { particles, looks, root, peak: 0 }
  }

  /** Where nearly all of an effect happens. A few sparks that fly far don't make the rest tiny. */
  private reachOf(effect: Effect) {
    const { particles, looks } = effect
    const drawn = new Set(looks.map((x) => x.mesh))
    const systems = particles.systems.filter((_, i) => particles.systems[i].data.look && drawn.size)
    const spots: { at: THREE.Vector3; reach: number; weight: number }[] = []
    let most = 0
    particles.restart()
    for (let time = 0; time <= LOOK_AHEAD && !particles.isFinished; time += 1 / 15) {
      particles.advance(1 / 15)
      let seen = 0
      for (const { particles: all } of systems) {
        for (const p of all) {
          const reach = Math.min(Math.abs(p.size.x), 50) / 2
          const weight = reach * reach * Math.min(p.color.w, 1)
          seen += weight
          if (weight > 1e-6) {
            spots.push({ at: p.position.clone(), reach, weight: reach * Math.min(p.color.w, 1) })
          }
        }
      }
      if (seen > most) {
        most = seen
        effect.peak = time + 1 / 15
      }
    }
    particles.restart()
    const box = new THREE.Box3()
    if (spots.length) {
      const span = (axis: 'x' | 'y' | 'z') => {
        const all = spots.reduce((sum, s) => sum + s.weight, 0)
        /** Past all but a small part of them, where big ones count for more. */
        const edge = (side: 1 | -1) => {
          const ends = spots.map((s) => ({ at: s.at[axis] + s.reach * 0.7 * side, weight: s.weight })).sort((a, b) => (b.at - a.at) * side)
          let left = all * 0.07
          return (ends.find((s) => (left -= s.weight) <= 0) ?? ends[ends.length - 1]).at
        }
        return [edge(-1), edge(1)]
      }
      const [x, y, z] = [span('x'), span('y'), span('z')]
      box.set(new THREE.Vector3(x[0], y[0], z[0]), new THREE.Vector3(x[1], y[1], z[1]))
      const smallest = 0.05
      const size = box.getSize(new THREE.Vector3())
      box.expandByVector(new THREE.Vector3(...size.toArray().map((s) => Math.max(0, smallest - s) / 2)))
    }
    return box
  }

  /** An effect at the moment there is the most of it, for who doesn't want it to move. */
  showPeak() {
    this.seekEffect(this.effect?.peak ?? 0)
    this.draw()
  }

  private seekEffect(time: number) {
    if (this.effect) {
      this.effect.particles.restart()
      this.effect.particles.advance(time)
    }
  }

  /** Has the model that is shown play this. False when it doesn't have what the clip moves. */
  setClip(clip: ClipData | null, below = ''): boolean {
    const rig = this.model?.rig
    if (!rig) {
      return false
    }
    // Going from one clip to the next doesn't turn it back to the front.
    const isFirst = !this.clip
    this.clip = clip
    this.time = 0
    const isFitting = rig.use(clip, below)
    if (isFirst && clip) {
      this.aim()
    }
    rig.pose(0)
    this.draw()
    return isFitting
  }

  play() {
    if (this.isPlaying || this.isDisposed) {
      return
    }
    if (this.clip && !this.isLooping && this.time >= this.clip.duration) {
      this.time = 0
    }
    if (this.time === 0) {
      this.effect?.particles.restart()
      this.events.onStart?.()
    }
    this.isPlaying = true
    this.last = performance.now()
    this.frame = requestAnimationFrame(this.tick)
  }

  pause() {
    this.isPlaying = false
    cancelAnimationFrame(this.frame)
  }

  restart() {
    this.pause()
    this.time = 0
    this.effect?.particles.restart()
    this.play()
  }

  /** Only clips can go to any time. */
  seek(time: number) {
    this.time = time
    this.model?.rig?.pose(time)
    this.draw()
  }

  private readonly tick = (now: number) => {
    if (!this.isPlaying) {
      return
    }
    // The first frame can be from just before it started.
    const seconds = Math.min(Math.max(now - this.last, 0) / 1000, MAX_FRAME) * this.speed
    this.last = now
    this.time += seconds
    if (this.effect) {
      this.effect.particles.advance(seconds)
      if (this.effect.particles.isFinished && !this.clip) {
        this.finish(PAUSE)
      }
    }
    if (this.clip) {
      if (this.time >= this.clip.duration) {
        if (this.isLooping) {
          this.time %= Math.max(this.clip.duration, 1e-3)
        } else {
          this.time = this.clip.duration
          this.end()
        }
      }
      this.model?.rig?.pose(this.time)
    }
    this.events.onTime?.(this.time)
    this.draw()
    if (this.isPlaying) {
      this.frame = requestAnimationFrame(this.tick)
    }
  }

  private rested = 0

  private finish(pause: number) {
    if (!this.isLooping) {
      this.end()
      this.time = 0
      this.effect?.particles.restart()
      return
    }
    this.rested ||= this.time
    if (this.time - this.rested >= pause) {
      this.rested = 0
      this.time = 0
      this.effect?.particles.restart()
      this.events.onStart?.()
    }
  }

  private end() {
    this.pause()
    this.events.onEnd?.()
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
      if (this.effect) {
        this.camera.updateMatrixWorld()
        const eye = this.stage.worldToLocal(this.camera.position.clone())
        this.effect.looks.forEach((x) => x.update(eye))
      }
      this.renderer.render(this.scene, this.camera)
    }
  }

  private clear() {
    this.pause()
    this.time = 0
    this.rested = 0
    this.clip = null
    if (this.model) {
      this.stage.remove(this.model.root)
      if (this.effect) {
        this.stage.remove(this.effect.root)
      }
      letGo(this.model, this.effect)
      this.model = null
      this.effect = null
    }
  }

  dispose() {
    this.isDisposed = true
    this.canvas.removeEventListener('mousedown', keepFromScrolling)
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

const ballWith = (material: string): PlacedItem[] => [{ item: { ...BALL_ITEM, materials: [material] }, place: new THREE.Matrix4() }]

function letGo(model: Model, effect: Effect | null) {
  model.own.forEach((x) => x.dispose())
  model.skeletons.forEach((x) => x.dispose())
  effect?.looks.forEach((x) => x.dispose())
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

function build(items: PlacedItem[], meshes: Map<string, LoadedMesh | null>, materials: Map<string, THREE.Material | null>, missing: THREE.Material, nodes?: RigNode[]): Model {
  const root = new THREE.Group()
  const model: Model = { root, own: [], rig: nodes ? new Rig(nodes, root) : null, skeletons: [] }
  for (const { item, place } of items) {
    const loaded = meshes.get(item.mesh)
    if (!loaded) {
      continue
    }
    const drawn = item.materials.map((key) => {
      return (key ? materials.get(key) : missing) || HIDDEN
    })
    if (drawn.every((x) => x === HIDDEN)) {
      continue
    }
    // Submeshes without a material of their own aren't drawn.
    while (drawn.length < loaded.geometry.groups.length) {
      drawn.push(HIDDEN)
    }
    const { skin } = loaded.data
    const { rig } = model
    if (rig && item.node !== undefined) {
      const mesh = moving(loaded, drawn, item, rig, model)
      mesh.castShadow = item.castShadows
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      continue
    }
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

/** Follows the rig: with its bones, or as a whole on the object it belongs to. */
function moving({ geometry, data: { skin } }: LoadedMesh, materials: THREE.Material[], { node, boneNodes }: RenderItem, rig: Rig, model: Model): THREE.Mesh {
  if (!skin || !boneNodes || boneNodes.length * 16 < skin.bindPoses.length) {
    const mesh = new THREE.Mesh(geometry, materials)
    rig.bones[node!].add(mesh)
    return mesh
  }
  const mesh = new THREE.SkinnedMesh(geometry, materials)
  const skeleton = new THREE.Skeleton(
    // Without its bone, that part follows the object the mesh is on.
    boneNodes.map((x) => rig.bones[x < 0 ? node! : x]),
    boneNodes.map((_, i) => new THREE.Matrix4().fromArray(skin.bindPoses, i * 16))
  )
  mesh.bind(skeleton, new THREE.Matrix4())
  model.skeletons.push(skeleton)
  model.root.add(mesh)
  return mesh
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
