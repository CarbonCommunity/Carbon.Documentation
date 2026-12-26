import * as THREE from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import type { AssetClient } from '../../../rust-files/client'
import type { MapPath, MapWorldInfo, Monument, PrefabSet } from '../world/map-data'
import { FrameBudget, WorkPriority } from './frame-budget'
import { emptyProfile, frameProfiler, GpuTimer, type ProfileReport } from '../../../rust-files/render/frame-profiler'
import { createTexture, detectCaps, dropPixels, type GpuCaps } from '../../../rust-files/render/gpu-textures'
import { GeometryPool } from './geometry-pool'
import { GrassRenderer } from './grass-renderer'
import { Impostors } from './impostors'
import { createTerrainSharedUniforms, type TerrainSharedUniforms } from '../../../rust-files/render/material-factory'
import { MarkerLayer } from './marker-layer'
import { Occlusion } from './occlusion'
import { PathRenderer } from './path-renderer'
import { PostProcessing } from './post-processing'
import { CollisionWorld } from './collision-world'
import { Ambience, type Place } from './ambience'
import { FramePacer } from './frame-pacer'
import { FLASHLIGHT, isSunless, VolumeType } from './environment-volumes'
import { Footsteps, groundOf, shoesOf } from './footsteps'
import { HeadMotion } from './head-motion'
import { EYES, Walker, type WalkInput, type WalkGround } from './walker'
import { lockMouse, MouseLook } from './mouse-look'
import { OtherPlayers, type PlayerPlace } from './other-players'
import { Player } from './player'
import type { Movement } from './player-motion'
import { type LoadProgress, type MemoryUse, PropLoader } from './prop-loader'
import { PropRenderer } from './prop-renderer'
import { ProgramTuning } from './program-tuning'
import { ShaderWarmup } from './shader-warmup'
import { SkyEnvironment } from './sky-environment'
import { NO_WATER, type TerrainField } from './terrain-field'
import { type TerrainOverlay, TerrainRenderer } from './terrain-renderer'
import { WaterRenderer } from './water-renderer'

export interface ViewerSettings {
  shadows: boolean
  grass: boolean
  /** Multiplier on object draw distances. */
  detail: number
  textureSize: number
  viewDistance: number
  /** Bloom, colour grading and vignette. */
  postProcessing: boolean
  /** Ray-marched, shadowed haze near the camera. */
  volumetricFog: boolean
  /** Edges smoothed over several frames, on top of the smoothing within one. */
  temporalSmoothing: boolean
  /** Whether tunnels, caves and rooms are darker than outside. */
  environmentVolumes: boolean
  /** Clouds with a body, and their shadows. Off leaves flat ones on the sky. */
  clouds: boolean
  /** Strength of all fog (ground fog and distance / valley haze): 0 = none, 1 = default, 2 = double. */
  fog: number
  /** Frames a second the picture gives up some of its sharpness for. 0 never does. */
  frameGoal: number
}

/** How it feels to be on foot. */
export interface WalkSettings {
  /** How much the view moves with the steps, 0 to 1. */
  headMotion: number
  /** Degrees from the bottom of the view to its top, as Unity and the game count them. */
  walkFov: number
  /** Of the mouse, 1 is as usual. */
  lookSpeed: number
  /** Pushing the mouse forward looks down. */
  walkInvert: boolean
  /** Of walking, running and swimming, 1 is as in the game. */
  walkSpeed: number
  /** Metres a second when going through anything. */
  noclipSpeed: number
}

export interface FrameStats {
  fps: number
  calls: number
  triangles: number
  props: { instancedBatches: number; staticGroups: number; instances: number; drawn: number }
  grass: { cells: number; instances: number; batches: number }
  paths: { chunks: number; drawn: number; geometries: number }
  memory: MemoryUse
  /** Longest frame in the last half second (ms). */
  worstFrame: number
  /** Average main-thread streaming work per frame (ms). */
  work: number
  /** Jobs waiting for frame time. */
  queued: number
  /** Where the frames' time went over the last half second. */
  profile: ProfileReport
  /** The size of the 3D picture as a part of the canvas's own. */
  scale: number
  /** How far away small things show, as a part of what the settings say. */
  reach: number
  /** How high the square is that something in the background has to fill to be drawn, as a part of the picture. */
  least: number
}

const MIRROR = new THREE.Matrix4().makeScale(1, 1, -1)

/**
 * A readable name for a three.js program: built-in shaders start their cache key with the shader
 * id (depth, physical, …); custom ones go by material name.
 */
function shaderLabel(program: { name: string; cacheKey: string }) {
  const id = program.cacheKey.split(',', 1)[0]
  const builtIn = id.length > 0 && id.length <= 24 && !/\s/.test(id)
  return program.name ? `${builtIn ? id + ':' : ''}${program.name}` : builtIn ? id : 'custom'
}
/** The camera counts as moving this long after it did (ms). */
const MOVING = 250
const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'])
/** Only on foot: elsewhere they are part of the browser's own shortcuts. */
const WALK_KEYS = new Set(['ControlLeft', 'KeyC'])

const FLASHLIGHT_POWER = 5
/** This far under the ground (m), in a place without daylight, nothing of the surface can be seen. */
const DEEP = 15
/** What is closer to the camera isn't drawn (m). On foot their own body is close. */
const NEAR = 0.3
const NEAR_ON_FOOT = 0.03
/** Degrees of the view from bottom to top when looking from above. */
const FOV = 60
/** With the wheel at rest for this long (ms), zooming starts anew. */
const ZOOM_PAUSE = 400
/** Nothing to zoom to or hold on to is closer than this (m). */
const CLOSE = 6
/** The camera ends up this far behind the body when walking ends (m). */
const BACK = 3.6
/** How high the eyes of someone standing are (m). */
const STANDING_EYES = 1.5
/** Radians per pixel of mouse movement. */
const LOOK_SENSITIVITY = 0.0022

/**
 * The 3D map: owns the WebGL renderer, camera and controls, and the terrain / water / sky / prop
 * renderers. Everything world-related sits under a root that mirrors Z, so Unity coordinates (from
 * the server and the bundles) are used as-is.
 */
export class MapScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly controls: MapControls
  readonly root = new THREE.Group()
  readonly caps: GpuCaps
  readonly environment: SkyEnvironment
  private readonly post: PostProcessing
  readonly shared: TerrainSharedUniforms = createTerrainSharedUniforms()
  readonly props: PropRenderer
  private readonly impostors: Impostors
  /** What is hidden behind other things isn't drawn. */
  readonly occlusion: Occlusion
  field: TerrainField | null = null
  terrain: TerrainRenderer | null = null
  water: WaterRenderer | null = null
  loader: PropLoader | null = null
  paths: PathRenderer | null = null
  grass: GrassRenderer | null = null
  private terrainTextures: THREE.Texture[] = []
  /** Spreads scene insertions and texture uploads over frames. */
  readonly budget = new FrameBudget()
  readonly warmup: ShaderWarmup
  private readonly tuning: ProgramTuning
  /** Monument markers, positioned from the render loop. */
  readonly markers: MarkerLayer
  /** Pending wheel zoom (log scale) and the point it zooms towards (three.js space). */
  private zoomPending = 0
  private readonly zoomPoint = new THREE.Vector3()
  /** Where the pointer was and when the wheel turned last. */
  private readonly zoomFrom = new THREE.Vector2()
  private zoomTime = -Infinity
  /** Camera flight towards a focused point. */
  private flight: { t: number; duration: number; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; fromOffset: THREE.Vector3; toOffset: THREE.Vector3 } | null = null
  private readonly raycaster = new THREE.Raycaster()
  /** Canvas size in CSS pixels, kept from resize() so the frame loop never reads layout. */
  private viewWidth = 1
  private viewHeight = 1
  /** A new size empties the canvas, so it waits for the next frame, which fills it again. */
  private isResized = false
  /** Says how large the picture is drawn and how long loading may take. */
  private readonly pacer = new FramePacer(() => this.sizePicture())
  private readonly canvasSize = new THREE.Vector2(1, 1)
  private readonly lastView = new THREE.Matrix4()
  private movedAt = -Infinity
  private lastVersion = -1

  /** Fingers on the canvas, in page coordinates. */
  private readonly touches = new Map<number, THREE.Vector2>()
  /** The browser took the graphics context away. Nothing draws from here on. */
  onContextLost: (() => void) | null = null

  /** Called before each frame is drawn, with the seconds since the last one. */
  onFrame: ((seconds: number) => void) | null = null
  /** Drawn on the ground of the next world. */
  terrainOverlay: TerrainOverlay | null = null
  /** Without it the ground below shows. On foot there always is water. */
  showsWater = true
  /** Runs once the picture is on the canvas, to draw over it. */
  onDrawn: (() => void) | null = null

  private readonly timer = new THREE.Timer()
  readonly keys = new Set<string>()
  /** Moves the camera instead of the keys here, and then the camera doesn't have to look at the ground. */
  pilot: ((dt: number) => void) | null = null
  /** With a pilot: the camera still doesn't go through the ground. */
  staysAbove = false
  private readonly resizeObserver: ResizeObserver
  private readonly cameraUnity = new THREE.Vector3()
  private readonly viewProjection = new THREE.Matrix4()
  private readonly frustum = new THREE.Frustum()
  private frameHandle = 0
  private frames = 0
  private fpsTime = 0
  private disposed = false
  stats: FrameStats = {
    fps: 0,
    calls: 0,
    triangles: 0,
    props: { instancedBatches: 0, staticGroups: 0, instances: 0, drawn: 0 },
    grass: { cells: 0, instances: 0, batches: 0 },
    paths: { chunks: 0, drawn: 0, geometries: 0 },
    memory: { used: 0, budget: 0, reach: 1 },
    worstFrame: 0,
    work: 0,
    queued: 0,
    profile: emptyProfile(),
    scale: 1,
    reach: 1,
    least: 0,
  }
  private worstFrame = 0
  private readonly gpuTimer: GpuTimer
  private workTime = 0
  private lastFrame = 0
  private isInShadowPass = false

  constructor(
    private readonly container: HTMLElement,
    private settings: ViewerSettings,
    /** Bytes of models and textures to stay under. */
    private readonly memoryBudget: number
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true, logarithmicDepthBuffer: false })
    // Asking for the compiler's messages waits for it, which stalls frames.
    this.renderer.debug.checkShaderErrors = false
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    // The scene renders into PostProcessing's multisampled HDR target; it does the anti-aliasing
    // (MSAA resolve), tone mapping and sRGB output. Tone mapping here only applies to the canvas.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.9
    // Several passes a frame: stats are reset once per frame, before the scene pass.
    this.renderer.info.autoReset = false
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.gpuTimer = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.tabIndex = 0
    this.renderer.domElement.setAttribute('role', 'application')
    this.renderer.domElement.setAttribute('aria-label', '3D map. Move with W A S D or the arrow keys, up and down with E and Q.')
    container.appendChild(this.renderer.domElement)
    this.caps = detectCaps(this.renderer)

    // A material shared by instanced and plain meshes needs a program for each, and every change between them
    // costs time: so all of one kind first.
    const kind = (item: THREE.RenderItem) => ((item.object as THREE.InstancedMesh).isInstancedMesh ? 1 : 0)
    const program = (item: THREE.RenderItem) => (item.material.userData.program as number | undefined) ?? 0
    const reversed = this.renderer.capabilities.reversedDepthBuffer
    if (reversed) {
      // With a reversed depth buffer three.js reverses each sorted render list whole, which flips
      // renderOrder as well as depth. Sort into the mirror of the wanted order so it ends up right:
      // opaque front to back, transparent back to front, renderOrder ascending in both.
      this.renderer.setOpaqueSort((a, b) => b.groupOrder - a.groupOrder || b.renderOrder - a.renderOrder || program(b) - program(a) || kind(b) - kind(a) || b.material.id - a.material.id || a.z - b.z || b.id - a.id)
      this.renderer.setTransparentSort((a, b) => b.groupOrder - a.groupOrder || b.renderOrder - a.renderOrder || b.z - a.z || b.id - a.id)
    }
    this.camera = new THREE.PerspectiveCamera(FOV, 1, reversed ? NEAR : 1, 60000)
    this.camera.position.set(0, 400, 400)

    // A press while the mouse is still locked, or on its way out of that, can't be captured. Controls would fail over it.
    const canvas = this.renderer.domElement
    canvas.setPointerCapture = (id) => {
      try {
        Element.prototype.setPointerCapture.call(canvas, id)
      } catch {
        // They go on without: only a drag that leaves the picture ends early.
      }
    }
    this.controls = new MapControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.screenSpacePanning = false
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.minDistance = 3
    this.controls.maxDistance = 9000
    // Zoom is handled here: towards the terrain point under the cursor, the whole rig scaled about it,
    // so the view never tilts or drifts the way the orbit target's own zoom-to-cursor does.
    this.controls.enableZoom = false

    this.root.matrixAutoUpdate = false
    this.root.matrix.copy(MIRROR)
    this.root.name = 'Unity world'
    this.scene.add(this.root)

    this.environment = new SkyEnvironment(this.renderer, this.scene)
    this.environment.setShadows(settings.shadows)
    this.post = new PostProcessing(this.renderer, this.postSettings(settings))
    this.environment.setFogAmount(settings.fog ?? 1)
    this.pacer.goal = settings.frameGoal
    this.warmup = new ShaderWarmup(this.renderer, this.scene, this.camera, this.budget)
    this.tuning = new ProgramTuning(this.renderer)

    this.props = new PropRenderer({ detailFactor: 160 * settings.detail, maxDistance: settings.viewDistance, shadows: settings.shadows }, new GeometryPool(this.renderer))
    this.root.add(this.props.group)
    this.occlusion = new Occlusion(this.renderer)
    this.props.occlusion = this.occlusion
    this.impostors = new Impostors(this.renderer, this.shared, this.budget, this.renderOnly, (objects) => this.warmup.prepare(objects))
    this.props.setImpostors(this.impostors)
    // What casts shadows isn't what is in view, so props are swapped for the shadow pass.
    const { shadow } = this.environment.sun
    const updateMatrices = shadow.updateMatrices.bind(shadow)
    shadow.updateMatrices = (light) => {
      if (!this.isInShadowPass) {
        this.props.beginShadows()
        this.paths?.beginShadows()
      }
      this.isInShadowPass = true
      if (this.terrain?.canCast) {
        this.terrain.caster.mesh.visible = true
      }
      updateMatrices(light)
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.isResized = true
      this.pacer.wake()
    })
    this.resizeObserver.observe(container)
    this.resize()

    this.head.onStep = (isLeft, move) => this.footsteps?.step(isLeft, move)
    this.head.onLand = (move) => this.footsteps?.land(move)
    this.renderer.domElement.addEventListener('keydown', this.onKeyDown)
    this.renderer.domElement.addEventListener('keyup', this.onKeyUp)
    this.renderer.domElement.addEventListener('blur', this.onBlur)
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.addEventListener('wheel', this.onWheel, { passive: false })
    this.renderer.domElement.addEventListener('pointermove', this.onPinch)
    this.renderer.domElement.addEventListener('pointerup', this.onTouchEnd)
    this.renderer.domElement.addEventListener('pointercancel', this.onTouchEnd)
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLoss)
    document.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('beforeunload', this.onLeave)
    frameProfiler.start()
    this.markers = new MarkerLayer(container, this.renderer, (monument) => this.focus(monument.position, 220))
    this.frameHandle = requestAnimationFrame(this.frame)
  }

  /** Draws only what things can stand on: the land, roads and objects, without water, grass and marks. */
  drawSurfaces(target: THREE.WebGLRenderTarget, camera: THREE.Camera) {
    const { shadow } = this.environment.sun
    const { needsUpdate } = shadow
    const wanted = new Set<THREE.Object3D | undefined>([this.root, this.terrain?.mesh, this.paths?.group, this.props.group])
    // Without its lights every material would need another program.
    const others = [...this.scene.children, ...this.root.children].filter((x) => x.visible && !wanted.has(x) && !(x instanceof THREE.Light))
    const before = this.renderer.getRenderTarget()
    shadow.needsUpdate = false
    for (const other of others) other.visible = false
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, camera)
    this.renderer.setRenderTarget(before)
    for (const other of others) other.visible = true
    shadow.needsUpdate = needsUpdate
  }

  /** Draws just these objects, in the scene's own light, into whatever target is set. */
  private renderOnly = (objects: THREE.Object3D[], camera: THREE.Camera) => {
    const { shadow } = this.environment.sun
    const { needsUpdate } = shadow
    const children = this.root.children
    const only = new THREE.Group()
    only.children = objects
    for (const object of objects) {
      object.parent = only
    }
    only.parent = this.root
    shadow.needsUpdate = false
    this.root.children = [only]
    this.environment.sky.visible = false
    this.renderer.autoClear = false
    this.renderer.render(this.scene, camera)
    this.renderer.autoClear = true
    this.environment.sky.visible = true
    this.root.children = children
    shadow.needsUpdate = needsUpdate
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'KeyL' && this.walking && !e.repeat && (!e.ctrlKey || this.keys.has('ControlLeft')) && !e.metaKey && !e.altKey) {
      this.toggleFlashlight()
      e.preventDefault()
    }
    if (e.code === 'KeyO' && this.walking && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.setNoclip(!this.isNoclip)
      e.preventDefault()
    }
    if (KEYS.has(e.code) || (this.walking && WALK_KEYS.has(e.code))) {
      this.keys.add(e.code)
      e.preventDefault()
    }
    // Flies slower. By itself it does nothing in browsers.
    if (e.key === 'Control') this.keys.add(e.code)
  }

  toggleFlashlight() {
    FLASHLIGHT.x = FLASHLIGHT.x > 0 ? 0 : FLASHLIGHT_POWER
  }

  /** The right button looks around, and letters fly. */
  isLooking = false

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
  }

  private onBlur = () => this.keys.clear()

  /** Walking on while crouched, or flying ahead slowly, is Ctrl+W, which no page can take from the browser unless it fills the screen: it asks first. The same while the mouse is hidden. */
  private onLeave = (e: BeforeUnloadEvent) => {
    if (((this.walking || this.isLooking) && (this.keys.has('ControlLeft') || this.keys.has('ControlRight'))) || document.pointerLockElement === this.renderer.domElement) {
      e.preventDefault()
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    this.renderer.domElement.focus({ preventScroll: true })
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY))
    }
    this.flight = null
    if (this.walking && document.pointerLockElement !== this.renderer.domElement) {
      this.lockPointer()
    }
  }

  // --- first person -----------------------------------------------------------------------------

  /** Walking on foot instead of orbiting. */
  walking = false
  private walkYaw = 0
  private walkPitch = 0
  private readonly walkInput: WalkInput = { forward: 0, right: 0, yaw: 0, pitch: 0, run: false, duck: false, jump: false }
  private readonly ground: WalkGround = {
    heightAt: (x, z) => this.field?.heightAt(x, z) ?? 0,
    waterAt: (x, z, y) => {
      if (y !== undefined && ((this.loader?.volumes.typeAt(x, y + 0.5, z) ?? 0) & VolumeType.Dry)) return NO_WATER
      return this.field?.waterLevelAt(x, z) ?? 0
    },
  }
  private readonly walker = new Walker(this.ground)
  /** Their body. Only there once the game's files are open. */
  readonly player = new Player({ root: this.root, ground: this.ground, collision: () => this.collision, shadows: () => this.environment.movingShadows })
  readonly others = new OtherPlayers(this.root, () => this.container, () => this.environment.movingShadows)
  private movement: Movement | null = null
  /** Where the camera went when walking ended. Going on from right there gets back into the body. */
  private leftFrom: { camera: THREE.Vector3; yaw: number; pitch: number; isNew: boolean } | null = null
  private readonly eye = { x: 0, y: 0, z: 0 }
  private walkSettings: WalkSettings = { headMotion: 1, walkFov: 70, lookSpeed: 1, walkInvert: false, walkSpeed: 1, noclipSpeed: 10 }
  private readonly head = new HeadMotion()
  /** Prefab colliders around the walker; built from the loaded props. */
  private collision: CollisionWorld | null = null

  /** What is solid around the walker changed. */
  refreshCollision() {
    this.collision?.invalidate()
  }

  private isSurfaceHidden = false
  /** Lamps go by the clock. */
  private hour = 12
  private collisionLoaded = -1
  private collisionCheck = 0
  /** Reads the game's files, once there are any. */
  client: AssetClient | null = null
  /** What was placed on the map so far, in the order it came. Without what grows. */
  placed: PrefabSet[] = []
  private ambience: Ambience | null = null
  private footsteps: Footsteps | null = null
  /** What the feet stand on: the land, or something solid on it. */
  private readonly underFeet = ({ x, y, z }: Movement) => {
    const { field } = this
    const land = this.ground.heightAt(x, z)
    const hit = this.collision?.raycast(x, y + 0.5, z, 0, -1, 0, 1)
    const isOnThing = !!hit && y + 0.5 - hit.distance > (Math.abs(land - y) < 1 ? land - 0.02 : -Infinity)
    // In tunnels the sea is overhead.
    const depth = land > y + 1.5 ? 0 : this.ground.waterAt(x, z, y) - y
    return { ground: groundOf(isOnThing ? hit.material : null, (layer) => field?.splatAt(x, z, layer) ?? 0), depth }
  }
  private readonly placeOf = (): Place => {
    const { x, y, z } = this.cameraUnity
    const biome = this.field?.dominantBiome(x, z) ?? -1
    const environment = this.loader?.volumes.typeAt(x, y, z) ?? 0
    return { biome, topology: this.field?.topologyAt(x, z) ?? 0, environment: environment & ~VolumeType.Dry, isUnderWater: environment === 0 && y > this.ground.heightAt(x, z) && y < this.ground.waterAt(x, z), hour: this.hour }
  }

  /** Flying through everything while walking. */
  isNoclip = false
  onNoclipChange: ((on: boolean) => void) | null = null

  private placeWalker(x: number, y: number, z: number) {
    const ground = this.ground.heightAt(x, z)
    // Inside the ground there is nothing to stand on, but in a tunnel or cave there is.
    const isBuried = y < ground - 1 && !((this.loader?.volumes.typeAt(x, y + 1, z) ?? 0) & ~VolumeType.Dry)
    this.walker.place(x, isBuried ? ground : y, z)
  }

  setNoclip(on: boolean) {
    if (on === this.isNoclip || (on && !this.walking)) return
    this.isNoclip = on
    // Lets go of the speed it had, and falls from where it is.
    if (!on) this.placeWalker(this.walker.x, this.walker.y, this.walker.z)
    this.onNoclipChange?.(on)
  }

  /** Called when walking starts or stops (also when focus() ends it). */
  onWalkChange: ((walking: boolean) => void) | null = null

  private readonly mouse = new MouseLook()

  private lockPointer() {
    lockMouse(this.renderer.domElement, true)
  }

  private onMouseMove = (e: MouseEvent) => {
    if (!this.walking) return
    const locked = document.pointerLockElement === this.renderer.domElement
    // Without pointer lock (refused), dragging looks around.
    if (!locked && (e.buttons === 0 || e.target !== this.renderer.domElement)) return
    this.mouse.read(e)
    const speed = LOOK_SENSITIVITY * this.walkSettings.lookSpeed
    this.walkYaw -= this.mouse.x * speed
    this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - this.mouse.y * speed * (this.walkSettings.walkInvert ? -1 : 1), -1.5, 1.5)
  }

  /** The ground, or the water over it (three.js space). */
  private walkGround(x: number, z: number) {
    const field = this.field
    if (!field) return 0
    const ground = field.heightAt(x, -z)
    return field.sea.has(x, -z) ? Math.max(ground, field.oceanLevel - 1.1) : ground
  }

  /**
   * Starts or stops first-person walking. Starting takes the mouse (pointer lock) where allowed. `isHere` goes on from
   * where the camera is, and leaves it where it got to.
   */
  setWalking(on: boolean, isHere = false) {
    if (on === this.walking) return
    this.walking = on
    this.flight = null
    this.zoomPending = 0
    this.keys.clear()
    this.controls.enabled = !on
    if (this.renderer.capabilities.reversedDepthBuffer) {
      this.camera.near = on ? NEAR_ON_FOOT : NEAR
    }
    this.camera.fov = on ? this.walkSettings.walkFov : this.flyFov
    this.camera.updateProjectionMatrix()
    this.head.reset()
    const forward = this.camera.getWorldDirection(new THREE.Vector3())
    forward.y = 0
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1)
    forward.normalize()
    if (on) {
      // The land, roads and things may have changed since the last walk.
      this.refreshCollision()
      // Stand where the orbit pivot was, facing the way the camera faced.
      const t = this.controls.target
      this.walkYaw = Math.atan2(-forward.x, -forward.z)
      const { x, y, z } = this.camera.position
      this.walkPitch = isHere ? Math.asin(THREE.MathUtils.clamp(this.camera.getWorldDirection(new THREE.Vector3()).y, -0.997, 0.997)) : 0
      const { spot } = this.player
      if (isHere && spot && this.leftFrom && this.leftFrom.camera.distanceTo(this.camera.position) < 0.05) {
        this.walker.place(spot.x, spot.y, spot.z)
        this.walkYaw = this.leftFrom.yaw
        this.walkPitch = this.leftFrom.pitch
      } else if (isHere) this.placeWalker(x, y - EYES, -z)
      else this.walker.place(t.x, this.walkGround(t.x, t.z), -t.z)
      this.player.enter(-this.walkYaw)
      this.walk(0)
      this.renderer.domElement.focus()
      this.lockPointer()
    } else if (isHere) {
      const wasFlying = this.isNoclip
      this.isNoclip = false
      this.onNoclipChange?.(false)
      FLASHLIGHT.x = 0
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock()
      this.player.leave()
      // Who flew somewhere wants to look at what is there, not at a body far below.
      if (wasFlying) this.leftFrom = null
      else this.stepBack()
      this.controls.target.copy(this.camera.position).addScaledVector(this.camera.getWorldDirection(new THREE.Vector3()), 20)
      this.controls.update()
    } else {
      this.player.leave()
      this.setNoclip(false)
      FLASHLIGHT.x = 0
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock()
      }
      // Back to orbiting: pivot on the ground a little ahead, camera up and behind.
      const p = this.camera.position
      const tx = p.x + forward.x * 30
      const tz = p.z + forward.z * 30
      this.controls.target.set(tx, this.walkGround(tx, tz), tz)
      this.camera.position.set(p.x - forward.x * 30, this.controls.target.y + 45, p.z - forward.z * 30)
      this.camera.lookAt(this.controls.target)
      this.controls.update()
    }
    this.ambience?.dispose()
    this.ambience = on && this.client ? new Ambience(this.client, this.placeOf) : null
    this.footsteps?.dispose()
    this.footsteps = on && this.client ? new Footsteps(this.client, () => shoesOf(this.player.wears), this.underFeet) : null
    this.onWalkChange?.(on)
  }

  /** Out of the body and behind it, as far as there is room, so all of it is in view. */
  private stepBack() {
    const { spot } = this.player
    if (!spot) return
    const { camera } = this
    const [pitch, yaw] = [this.walkPitch, this.walkYaw]
    const middle = new THREE.Vector3(spot.x, spot.y + 1.05, -spot.z)
    const back = new THREE.Vector3(Math.sin(yaw), 0.32, Math.cos(yaw)).normalize()
    const hit = this.collision?.raycast(middle.x, middle.y, -middle.z, back.x, back.y, -back.z, BACK + 0.4)
    camera.position.copy(middle).addScaledVector(back, hit ? Math.max(0.6, hit.distance - 0.4) : BACK)
    // Not into a hillside. In tunnels the land is overhead.
    const ground = this.ground.heightAt(camera.position.x, -camera.position.z)
    if (spot.y > this.ground.heightAt(spot.x, spot.z) - 1) camera.position.y = Math.max(camera.position.y, ground + 0.6)
    camera.lookAt(middle)
    this.leftFrom = { camera: camera.position.clone(), yaw, pitch, isNew: true }
  }

  /** Deep in a tunnel nothing of the surface shows, but all of it would still be drawn behind the walls. */
  private hideSurface() {
    const { x, y, z } = this.cameraUnity
    const ground = this.field?.heightAt(x, z) ?? -Infinity
    const isDeep = ground - y > DEEP && isSunless(this.loader?.volumes.typeAt(x, y, z) ?? 0)
    this.props.setCeiling(isDeep ? ground - 5 : Infinity)
    if (!isDeep && !this.isSurfaceHidden) {
      return
    }
    this.isSurfaceHidden = isDeep
    for (const part of [this.terrain?.mesh, this.water?.group, this.grass?.group, this.paths?.group]) {
      if (part) {
        part.visible = !isDeep
      }
    }
  }

  private walk(dt: number) {
    const { keys, walkInput: input, eye } = this
    const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0)
    input.forward = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown')
    input.right = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')
    input.run = !!held('ShiftLeft', 'ShiftRight')
    input.duck = !!held('ControlLeft', 'KeyC')
    input.jump = !!held('Space')
    input.yaw = -this.walkYaw
    input.pitch = this.walkPitch
    const world = this.collision
    if (world) {
      // Re-gather when the walker moved on, or when more props finished loading nearby.
      this.collisionCheck += dt
      if (this.collisionCheck > 3 && this.loader && this.loader.loadedCount !== this.collisionLoaded) {
        this.collisionCheck = 0
        this.collisionLoaded = this.loader.loadedCount
        world.invalidate()
      }
      world.update(this.walker.x, this.walker.z)
    }
    if (this.isNoclip) this.walker.fly(input, dt, eye)
    else this.walker.update(input, world, dt, eye)
    this.camera.position.set(eye.x, eye.y, -eye.z)
    this.camera.rotation.set(this.walkPitch, this.walkYaw, 0, 'YXZ')
    // Shadows and fog follow the walker.
    this.controls.target.set(eye.x, this.walker.y, -eye.z)
  }

  private flyFov = FOV
  private zoomSpeed = 1

  /** For everything but walking. */
  setFlyView(fov: number, zoomSpeed: number) {
    this.zoomSpeed = zoomSpeed
    if (fov === this.flyFov) return
    this.flyFov = fov
    if (this.walking) return
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
  }

  setWalkSettings(settings: WalkSettings) {
    this.walkSettings = settings
    this.walker.pace = settings.walkSpeed
    this.walker.flySpeed = settings.noclipSpeed
    if (!this.walking || this.camera.fov === settings.walkFov) return
    this.camera.fov = settings.walkFov
    this.camera.updateProjectionMatrix()
  }

  /** The view goes along with the steps of the body, which has taken them already. */
  private moveHead(dt: number, move: Movement) {
    const { head, camera } = this
    head.update(dt, this.isNoclip ? null : move, this.player.step, this.player.headWay, this.walkSettings.headMotion)
    camera.position.x += Math.cos(this.walkYaw) * head.side
    camera.position.y += head.up
    camera.position.z -= Math.sin(this.walkYaw) * head.side
    camera.rotation.set(this.walkPitch - head.nod, this.walkYaw, 0, 'YXZ')
    camera.updateMatrixWorld()
    this.footsteps?.listen(camera)
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    if (this.walking) return
    // Two fingers on a touchpad come as a wheel with Ctrl that hardly moves.
    const isPinch = e.ctrlKey && Math.abs(e.deltaY) < 50
    const lines = isPinch ? 6 : e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
    this.zoomAt(e.clientX, e.clientY, Math.max(-400, Math.min(400, e.deltaY * lines)) * 0.0016 * this.zoomSpeed)
  }

  /** Two fingers: the controls turn the view, the change in their distance zooms. */
  private onPinch = (e: PointerEvent) => {
    const touch = this.touches.get(e.pointerId)
    if (!touch) return
    const [a, b] = [...this.touches.values()]
    const before = b ? a.distanceTo(b) : 0
    touch.set(e.clientX, e.clientY)
    if (this.walking || this.touches.size !== 2 || before < 1) return
    this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, Math.log(before / Math.max(1, a.distanceTo(b))))
  }

  private onTouchEnd = (e: PointerEvent) => {
    this.touches.delete(e.pointerId)
  }

  private onContextLoss = (e: Event) => {
    e.preventDefault()
    this.onContextLost?.()
  }

  /** Zooms towards what is under a point of the page. The amount is a log scale: negative comes closer. */
  private zoomAt(clientX: number, clientY: number, amount: number) {
    this.flight = null
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    // What is under the pointer stays there while it zooms, so it's only looked for once.
    const now = performance.now()
    const isSame = now - this.zoomTime < ZOOM_PAUSE && this.zoomFrom.distanceToSquared(ndc) < 1e-5
    this.zoomTime = now
    if (isSame) return this.zoomBy(amount)
    this.zoomFrom.copy(ndc)
    const hit = this.pickSurface(ndc)
    if (hit) {
      this.zoomPoint.copy(hit)
    } else {
      // Nothing under the cursor (sky): zoom along the cursor ray at the orbit distance.
      this.raycaster.setFromCamera(ndc, this.camera)
      this.zoomPoint.copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, this.camera.position.distanceTo(this.controls.target))
    }
    this.zoomBy(amount)
  }

  /** Where people look: the middle of what nothing covers, as a screen position, and how much of the picture that is. */
  readonly aim = new THREE.Vector2()
  private readonly room = new THREE.Vector2(1, 1)

  /** With panels on top of the picture, this is the part they leave free, in pixels. The picture stays as it is until it goes somewhere. */
  aimAt(free: { x: number; y: number; width: number; height: number }, all: { width: number; height: number }) {
    if (!all.width || !all.height) return
    this.aim.set(((free.x + free.width / 2) / all.width) * 2 - 1, 1 - ((free.y + free.height / 2) / all.height) * 2)
    this.room.set(free.width / all.width, free.height / all.height)
  }

  /** The way from the camera through there. */
  sightOf(out: THREE.Vector3) {
    return out.set(this.aim.x, this.aim.y, 0.5).unproject(this.camera).sub(this.camera.position).normalize()
  }

  /** How much of the height and the width of the picture is free. */
  get freePart() {
    return { wide: this.room.x, high: this.room.y }
  }

  /** What the middle of the picture has to look at from `side`, so that a place is where people look. */
  targetFor(place: THREE.Vector3, side: THREE.Vector3) {
    const ahead = side.clone().normalize().negate()
    const right = ahead.clone().cross(this.camera.up).normalize()
    const half = side.length() * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    return place.clone().addScaledVector(right, -this.aim.x * half * this.camera.aspect).addScaledVector(right.cross(ahead), -this.aim.y * half)
  }

  /** Finds what is drawn under a screen position, objects too. Without it there is only the land. */
  surfaceAt: ((ndc: THREE.Vector2) => THREE.Vector3 | null) | null = null

  /** The object, the land or the sea under a screen position. What is right in front of the camera doesn't count, like leaves: it would hold everything up. */
  pickSurface(ndc: THREE.Vector2): THREE.Vector3 | null {
    const ground = this.pickTerrain(ndc)
    const surface = this.surfaceAt?.(ndc)
    if (!surface) return ground
    const far = surface.distanceTo(this.camera.position)
    return far < CLOSE || (ground && ground.distanceTo(this.camera.position) < far) ? ground : surface
  }

  /** A flight or a zoom hasn't got there yet. */
  get isOnItsWay() {
    return this.flight !== null || this.zoomPending !== 0
  }

  /** Zooms towards a place. The amount is a log scale: negative comes closer. */
  zoomAbout(point: THREE.Vector3, amount: number) {
    this.flight = null
    this.zoomPoint.copy(point)
    this.zoomBy(amount)
  }

  private zoomBy(amount: number) {
    if (this.pilot) {
      // What it looks at can be anywhere on the line of sight, and would stop the zoom too soon.
      const { target } = this.controls
      const far = Math.min(8000, Math.max(4, this.camera.position.distanceTo(this.zoomPoint)))
      target.sub(this.camera.position).setLength(far).add(this.camera.position)
    }
    this.zoomPending += amount
  }

  /** Stops the camera where it is. */
  halt() {
    this.flight = null
    this.zoomPending = 0
  }

  /** The terrain (or sea, or its floor from under water) point under a screen position, three.js space; null for sky, or from under the ground. */
  pickTerrain(ndc: THREE.Vector2): THREE.Vector3 | null {
    const field = this.field
    if (!field) {
      return null
    }
    this.raycaster.setFromCamera(ndc, this.camera)
    const { origin, direction } = this.raycaster.ray
    const top = field.position[1] + field.size[1]
    if (origin.y <= field.heightAt(origin.x, -origin.z)) return null
    const isAbove = origin.y > field.oceanLevel && (this.showsWater || this.walking)
    const ground = (x: number, z: number) => (isAbove ? field.surfaceAt(x, -z) : field.heightAt(x, -z))
    const p = new THREE.Vector3()
    let t = 0
    let previous = 0
    for (let i = 0; i < 600 && t < 30000; i++) {
      p.copy(origin).addScaledVector(direction, t)
      const above = p.y - ground(p.x, p.z)
      if (above <= 0) {
        // Refine between the last point above ground and this one.
        let lo = previous
        let hi = t
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hi) / 2
          p.copy(origin).addScaledVector(direction, mid)
          if (p.y - ground(p.x, p.z) > 0) lo = mid
          else hi = mid
        }
        return p.copy(origin).addScaledVector(direction, hi)
      }
      if (direction.y >= 0 && p.y > top) {
        return null
      }
      previous = t
      t += Math.max(0.5, above * 0.5)
    }
    return null
  }

  /** Applies wheel zoom smoothly: camera and orbit target scale about the zoom point. */
  private applyZoom(dt: number) {
    if (Math.abs(this.zoomPending) < 1e-4) {
      this.zoomPending = 0
      return
    }
    const step = this.zoomPending * (1 - Math.exp(-dt * 14))
    this.zoomPending -= step
    let scale = Math.exp(step)
    const orbit = this.camera.position.distanceTo(this.controls.target)
    const minOrbit = this.controls.minDistance
    const maxOrbit = this.controls.maxDistance
    scale = Math.min(Math.max(scale, minOrbit / Math.max(orbit, 1e-3)), maxOrbit / Math.max(orbit, 1e-3))
    // Never through the point itself.
    const toPoint = this.camera.position.distanceTo(this.zoomPoint)
    if (toPoint * scale < 2) {
      scale = 2 / Math.max(toPoint, 1e-3)
      this.zoomPending = 0
    }
    if (Math.abs(scale - 1) < 1e-5) {
      this.zoomPending = 0
      return
    }
    this.camera.position.sub(this.zoomPoint).multiplyScalar(scale).add(this.zoomPoint)
    this.controls.target.sub(this.zoomPoint).multiplyScalar(scale).add(this.zoomPoint)
  }

  private applyFlight(dt: number) {
    const f = this.flight
    if (!f) {
      return
    }
    f.t = Math.min(1, f.t + dt / f.duration)
    const k = f.t < 0.5 ? 4 * f.t * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 3) / 2
    this.controls.target.lerpVectors(f.fromTarget, f.toTarget, k)
    // Interpolate the offset's direction and length separately, so the camera swings instead of cutting through the ground.
    const length = THREE.MathUtils.lerp(f.fromOffset.length(), f.toOffset.length(), k)
    const dir = new THREE.Vector3().copy(f.fromOffset).normalize().lerp(new THREE.Vector3().copy(f.toOffset).normalize(), k).normalize()
    this.camera.position.copy(this.controls.target).addScaledVector(dir, length)
    if (f.t >= 1) {
      this.flight = null
    }
  }

  /** How far everything in the last frame was, as the graphics card has it. */
  get depthTexture() {
    return this.post.sceneTarget.depthTexture!
  }

  setMarkersEnabled(enabled: boolean) {
    this.markers.setEnabled(enabled)
  }

  private resize() {
    this.isResized = false
    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)
    this.viewWidth = width
    this.viewHeight = height
    this.renderer.setSize(width, height, false)
    this.renderer.getDrawingBufferSize(this.canvasSize)
    this.sizePicture()
    this.pacer.wake()
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private sizePicture() {
    const { x, y } = this.canvasSize
    const { scale } = this.pacer
    this.post.setSize(Math.max(1, Math.round(x * scale)), Math.max(1, Math.round(y * scale)), x, y)
  }

  setSettings(settings: ViewerSettings) {
    this.settings = settings
    this.pacer.goal = settings.frameGoal
    this.pacer.wake()
    this.environment.setShadows(settings.shadows)
    this.post.setSettings(this.postSettings(settings))
    this.environment.setFogAmount(settings.fog ?? 1)
    this.props.setSettings({ detailFactor: 160 * settings.detail, maxDistance: settings.viewDistance, shadows: settings.shadows })
    this.loader?.invalidateRanges()
    this.loader?.changeTextureSize(settings.textureSize)
    this.paths?.setSettings(this.pathSettings())
    this.grass?.setSettings(this.grassSettings())
  }

  private postSettings(settings: ViewerSettings) {
    return { enabled: settings.postProcessing !== false, volumetric: settings.volumetricFog !== false, temporal: settings.temporalSmoothing !== false, fog: settings.fog ?? 1 }
  }

  private pathSettings() {
    return { detail: this.settings.detail, maxDistance: this.settings.viewDistance, shadows: this.settings.shadows }
  }

  private grassSettings() {
    return { enabled: this.settings.grass, detail: this.settings.detail }
  }

  setMonuments(monuments: Monument[]) {
    this.markers.setMonuments(monuments, this.field)
  }

  /** Builds terrain and water for a world, and frames the camera on it. */
  setWorld(info: MapWorldInfo, field: TerrainField) {
    this.clearWorld()
    this.field = field
    this.markers.setMonuments(info.monuments, field)
    this.terrain = new TerrainRenderer(field, (objects) => this.warmup.prepare(objects), this.terrainOverlay)
    this.terrain.setSplats(info.config?.splats ?? null)
    this.root.add(this.terrain.mesh, this.terrain.caster.mesh)
    this.water = new WaterRenderer(field, this.renderer, this.environment.clouds)
    this.root.add(this.water.group)
    this.props.biomeAt = (x, z) => field.dominantBiome(x, z)
    this.props.groundAt = (x, z) => field.heightAt(x, z)
    this.shared.terrainRectShared.value.set(field.position[0], field.position[2], field.size[0], field.size[2])
    this.shared.tTerrainHeightShared.value = field.heightTexture
    this.post.setTerrain(field)
    this.shared.terrainInfoShared.value.z = field.oceanLevel
    this.shared.terrainInfoShared.value.w = field.heightRes
    this.refreshTerrainMaps(info)

    // Start over the middle of the map, looking at it from the south-east.
    const cx = field.position[0] + field.size[0] / 2
    const cz = field.position[2] + field.size[2] / 2
    const span = Math.max(field.size[0], field.size[2])
    const ground = field.heightAt(cx, cz)
    this.controls.target.set(cx, Math.max(ground, field.oceanLevel), -cz)
    this.camera.position.set(cx + span * 0.35, ground + span * 0.45, -cz + span * 0.55)
    this.controls.update()
    this.environment.setWorld(span, field.oceanLevel, (x, z, out) => field.biomeWeights(x, z, out))

    if (info.time) {
      this.setTime(info.time.sunDirection, info.time.moonDirection, info.time.hour)
    }
  }

  /** Call after splat / biome / water / alpha maps arrive on the field. */
  refreshTerrainMaps(info: MapWorldInfo) {
    const field = this.field
    if (!field) {
      return
    }
    if (field.splatTextures && !field.macroTexture) {
      field.buildMacroColor(info.config?.splats ?? null)
    }
    this.terrain?.refreshMaps()
    this.water?.setWaterMap()
    const shared = this.shared
    shared.tTerrainBiome.value = field.biomeTexture
    shared.tSplat0Shared.value = field.splatTextures?.[0] ?? null
    shared.tSplat1Shared.value = field.splatTextures?.[1] ?? null
    shared.terrainInfoShared.value.x = field.splatTextures && field.macroTexture && field.biomeTexture ? 1 : 0
    const splats = info.config?.splats
    if (splats) {
      const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
      for (let layer = 0; layer < Math.min(8, splats.length); layer++) {
        const splat = splats[layer]
        shared.splatTilingShared.value[layer] = splat.tiling > 0 ? splat.tiling : 5
        for (let b = 0; b < 5; b++) {
          const biome = splat.biomes[b]
          shared.splatTintShared.value.set([toLinear(biome.color[0]), toLinear(biome.color[1]), toLinear(biome.color[2])], (layer * 5 + b) * 3)
          shared.splatOverlayShared.value.set([toLinear(biome.overlay[0]), toLinear(biome.overlay[1]), toLinear(biome.overlay[2]), biome.overlay[3]], (layer * 5 + b) * 4)
          shared.splatOverlayParamsShared.value.set([biome.smoothness, biome.normalIntensity, biome.blendFactor, biome.blendFalloff], (layer * 5 + b) * 4)
        }
      }
    }
  }

  setTime(sun: [number, number, number], moon?: [number, number, number], hour = this.hour) {
    this.hour = hour
    this.environment.setDirections(new THREE.Vector3(...sun), moon ? new THREE.Vector3(...moon) : undefined)
  }

  /** Called by `loadAssets` once it knows everything there is to draw, long before all of it is loaded. */
  onPlaced: (() => void) | null = null

  /**
   * Starts streaming bundle content: terrain texture arrays, then the level scene or placed prefabs,
   * which keep loading as the camera comes near them. `entities` gets the placed prefabs and gives what
   * the server added to them. Resolves once what is in range has loaded.
   */
  async loadAssets(
    client: AssetClient,
    info: MapWorldInfo,
    prefabs: () => Promise<PrefabSet | null>,
    resources: () => Promise<PrefabSet | null>,
    paths: () => Promise<MapPath[] | null>,
    onProgress: (p: LoadProgress) => void,
    onProblem: (message: string) => void,
    entities?: (world: PrefabSet | null) => AsyncIterable<PrefabSet>
  ) {
    const field = this.field
    if (!field) {
      return
    }
    this.client = client
    this.placed = []
    this.player.clear()
    this.others.clear()
    this.loader?.dispose()
    this.collision?.dispose()
    const loader = new PropLoader(client, this.props, field, this.caps, this.shared, this.settings.textureSize, this.memoryBudget, this.renderer, this.budget, this.warmup, onProgress)
    this.loader = loader
    this.collision = new CollisionWorld(loader, (x, z, radius) => this.paths?.solidsNear(x, z, radius) ?? [])
    this.player.setFiles(client, loader)
    this.others.setFiles(client, loader)

    const config = info.config
    if (config && this.terrain) {
      onProgress({ label: 'Loading terrain textures', done: 0, total: 0, missing: 0 })
      try {
        const set = await client.terrainTextures(config.textureBundle, config.albedoArrays, config.normalArrays, 1024)
        if (this.loader !== loader) {
          return
        }
        const albedo = set.albedo ? createTexture(set.albedo, this.caps) : null
        const normal = set.normal ? createTexture(set.normal, this.caps) : null
        for (const t of [albedo, normal]) {
          if (t) {
            t.wrapS = t.wrapT = THREE.RepeatWrapping
            this.renderer.initTexture(t)
            dropPixels(t)
          }
        }
        this.terrainTextures = [albedo, normal].filter((t) => t !== null)
        this.terrain.setTextureArrays(albedo, normal)
        // Terrain-blended props (cliffs, rocks) sample the same layers.
        this.shared.tAlbedoArrayShared.value = albedo
        this.shared.tNormalArrayShared.value = normal
        this.shared.terrainInfoShared.value.y = albedo && normal ? 1 : 0
      } catch {
        if (this.loader === loader) {
          onProblem('The ground textures could not be read, so the ground stays in plain colors.')
        }
      }
      if (this.loader !== loader) {
        return
      }
    }

    // Hand-built levels keep their content in a scene of their own; procedural / custom maps place prefabs.
    const level = !info.procedural && !info.custom && info.level ? info.level : null
    const addSet = async (set: PrefabSet | null, grows = false) => {
      if (set && set.count > 0 && this.loader === loader) {
        if (!grows) this.placed.push(set)
        await loader.addPlacements(set)
      }
    }
    // Roads, rails and grass come from the procedural map scene's generators and the server's paths.
    const extras = client.procedural().then(async (assets) => {
      if (this.loader !== loader) {
        return
      }
      if (assets.foliage.length > 0 && field.splatTextures) {
        const grass = new GrassRenderer(assets.foliage, assets.foliageCellSize, field, loader, this.grassSettings())
        this.grass = grass
        this.root.add(grass.group)
      }
      const list = await paths().catch(() => null)
      if (list && this.loader === loader) {
        const renderer = new PathRenderer(field, loader, this.pathSettings(), new GeometryPool(this.renderer, 1 / 8))
        this.paths = renderer
        this.root.add(renderer.group)
        await renderer.build(list, assets)
        this.refreshCollision()
      }
    })
    const world = level ? null : prefabs().catch(() => null)
    const placed = Promise.all([level ? loader.loadLevel(level).catch(() => false) : world!.then((x) => addSet(x)).catch(() => null), resources().then((x) => addSet(x, true)).catch(() => null)])
    await Promise.all([
      placed.then(() => (loader.isListed = true)),
      extras.catch(() => {
        if (this.loader === loader) {
          onProblem('Some roads, rails or grass could not be read from the game files.')
        }
      }),
    ])
    if (this.loader === loader) {
      this.onPlaced?.()
      try {
        for await (const set of entities?.(await world) ?? []) {
          if (this.loader !== loader) {
            return
          }
          await addSet(set)
        }
      } catch {
        if (this.loader === loader) {
          onProblem('The server didn’t say where the recyclers, doors and other objects in monuments are, so they are missing.')
        }
      }
      await loader.idle()
    }
  }

  /** Drops all bundle-derived content (e.g. when another Bundles folder is picked). */
  clearAssets() {
    if (this.grass) {
      this.root.remove(this.grass.group)
      this.grass.dispose()
      this.grass = null
    }
    if (this.paths) {
      this.root.remove(this.paths.group)
      this.paths.dispose()
      this.paths = null
    }
    this.player.clear()
    this.others.clear()
    this.loader?.dispose()
    this.loader = null
    this.placed = []
    this.collision?.dispose()
    this.collision = null
    this.props.dispose()
    this.impostors.clear()
    this.client = null
    this.terrain?.setTextureArrays(null, null)
    for (const texture of this.terrainTextures) {
      texture.dispose()
    }
    this.terrainTextures = []
    this.shared.tAlbedoArrayShared.value = null
    this.shared.tNormalArrayShared.value = null
    this.shared.terrainInfoShared.value.y = 0
  }

  private clearWorld() {
    this.clearAssets()
    this.post.setTerrain(null)
    if (this.terrain) {
      this.root.remove(this.terrain.mesh, this.terrain.caster.mesh)
      this.terrain.dispose()
      this.terrain = null
    }
    if (this.water) {
      this.root.remove(this.water.group)
      this.water.dispose()
      this.water = null
    }
    this.field?.dispose()
    this.field = null
  }

  /** Turns the camera around what it looks at, until it's on this side of it. With a place it goes there, and as far away as `side` is long. */
  swing(side: THREE.Vector3, toTarget?: THREE.Vector3) {
    this.setWalking(false)
    const fromOffset = this.camera.position.clone().sub(this.controls.target)
    this.zoomPending = 0
    this.flight = {
      t: 0,
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.001 : Math.min(1.2, 0.5 + (toTarget?.distanceTo(this.controls.target) ?? 0) / 4000),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget?.clone() ?? this.controls.target.clone(),
      fromOffset,
      toOffset: toTarget ? side.clone() : side.clone().normalize().multiplyScalar(fromOffset.length()),
    }
  }

  /** Flies the camera to look at a world (Unity) position. */
  focus(position: [number, number, number], distance = 180) {
    this.setWalking(false)
    const field = this.field
    const ground = field ? field.surfaceAt(position[0], position[2]) : position[1]
    const target = new THREE.Vector3(position[0], Math.max(position[1], ground), -position[2])
    const fromOffset = this.camera.position.clone().sub(this.controls.target)
    // Keep the heading, but look down at a comfortable angle.
    const heading = new THREE.Vector3(fromOffset.x, 0, fromOffset.z)
    if (heading.lengthSq() < 1e-6) heading.set(0, 0, 1)
    heading.normalize()
    const pitch = THREE.MathUtils.degToRad(40)
    // From farther away in a small part of the picture.
    const far = distance / Math.max(0.5, Math.min(1, this.room.x, this.room.y))
    const toOffset = heading.multiplyScalar(Math.cos(pitch) * far).setY(Math.sin(pitch) * far)
    const travel = this.controls.target.distanceTo(target)
    this.zoomPending = 0
    this.flight = {
      t: 0,
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.001 : THREE.MathUtils.clamp(0.6 + travel / 4000, 0.6, 1.8),
      fromTarget: this.controls.target.clone(),
      toTarget: this.targetFor(target, toOffset),
      fromOffset,
      toOffset,
    }
  }

  private moveWithKeys(dt: number) {
    if (this.keys.size === 0) {
      return
    }
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    const height = this.field ? Math.max(5, this.camera.position.y - this.field.heightAt(this.camera.position.x, -this.camera.position.z)) : 50
    const speed = Math.min(400, Math.max(15, height * 0.9)) * (fast ? 4 : 1) * dt
    const forward = new THREE.Vector3()
    this.camera.getWorldDirection(forward)
    forward.y = 0
    forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize()
    const move = new THREE.Vector3()
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.add(forward)
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.sub(forward)
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.add(right)
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.sub(right)
    if (this.keys.has('KeyE')) move.y += 1
    if (this.keys.has('KeyQ')) move.y -= 1
    if (move.lengthSq() === 0) return
    move.normalize().multiplyScalar(speed)
    this.camera.position.add(move)
    this.controls.target.add(move)
  }

  /**
   * Keeps the orbit pivot on the ground and the camera above it. The pivot follows the ground by
   * moving the whole rig up or down, so following hills never tilts the view. A pilot flies anywhere,
   * through the ground and under water too, unless it wants to stay above.
   */
  private clampToTerrain() {
    const field = this.field
    if (!field || (this.pilot && !this.flight && !this.staysAbove)) return
    const target = this.controls.target
    const targetGround = field.surfaceAt(target.x, -target.z)
    if (!this.flight && !this.pilot) {
      const lift = (targetGround - target.y) * 0.15
      target.y += lift
      this.camera.position.y += lift
    }
    const cameraGround = field.surfaceAt(this.camera.position.x, -this.camera.position.z) + 1.6
    if (this.camera.position.y < cameraGround) {
      if (this.pilot && !this.flight) target.y += cameraGround - this.camera.position.y
      this.camera.position.y = cameraGround
    }
  }

  /** Where people are, for the others on the same map: on foot, or where the camera is. */
  get place(): PlayerPlace {
    if (this.movement && !this.isNoclip) return { ...this.movement, isFlying: false }
    const { x, y, z } = this.camera.position
    const ahead = this.camera.getWorldDirection(new THREE.Vector3())
    return { x, y: y - STANDING_EYES, z: -z, eyes: STANDING_EYES, bump: 0, yaw: Math.atan2(ahead.x, -ahead.z), pitch: Math.asin(Math.max(-1, Math.min(1, ahead.y))), vx: 0, vy: 0, vz: 0, isDucking: false, isJumping: false, airTime: 0, isOnLadder: false, isSwimming: false, isFlying: true }
  }

  /** Draws nothing while something else covers all of it. */
  isResting = false

  /** Something changes that people should see at once, so no frame may be left out. */
  private isBusy(now: number) {
    const { loader } = this
    return this.walking || this.others.isMoving || !!this.flight || this.zoomPending !== 0 || this.keys.size > 0 || now - this.movedAt < MOVING || this.budget.queued > 0 || !!loader?.isLoading || this.props.version !== this.lastVersion
  }

  /** Goes by when the screen shows it, not by when it's this one's turn: that is a bit later each time, and would make everything that moves tremble. */
  private frame = (now: number) => {
    if (this.disposed) return
    this.frameHandle = requestAnimationFrame(this.frame)
    if (this.isResting) return
    const frameStart = performance.now()
    if (!this.pacer.isDue(frameStart, this.isBusy(frameStart))) return
    if (this.isResized) this.resize()
    this.lastVersion = this.props.version
    const profiler = frameProfiler
    profiler.begin()
    const interval = this.lastFrame > 0 ? frameStart - this.lastFrame : 0
    this.worstFrame = Math.max(this.worstFrame, interval)
    this.lastFrame = frameStart
    this.timer.update(now)
    const dt = Math.min(0.1, this.timer.getDelta())
    const time = this.timer.getElapsed()

    if (this.walking) {
      this.walk(dt)
    } else {
      if (this.pilot) this.pilot(dt)
      else this.moveWithKeys(dt)
      this.applyZoom(dt)
      this.applyFlight(dt)
      this.controls.update(dt)
      this.clampToTerrain()
      if (this.leftFrom?.isNew) {
        // The ground may have moved the camera up, which is not people going elsewhere.
        this.leftFrom.camera.copy(this.camera.position)
        this.leftFrom.isNew = false
      }
    }
    this.camera.updateMatrixWorld()
    const move = this.walking ? this.walker.movement(this.walkInput, this.eye) : null
    this.movement = move
    this.player.update(dt, move, this.isNoclip, this.camera.position)
    this.others.update(dt, this.camera, this.player.groundAt)
    if (move) this.moveHead(dt, move)
    this.ambience?.update(dt)
    this.onFrame?.(dt)
    profiler.lap('camera')

    if (!this.lastView.equals(this.camera.matrixWorld)) {
      this.lastView.copy(this.camera.matrixWorld)
      this.movedAt = frameStart
    }
    const isMoving = frameStart - this.movedAt < MOVING
    this.cameraUnity.set(this.camera.position.x, this.camera.position.y, -this.camera.position.z)
    this.viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).multiply(MIRROR)
    const reversed = this.camera.reversedDepth
    this.frustum.setFromProjectionMatrix(this.viewProjection, THREE.WebGLCoordinateSystem, reversed)
    this.terrain?.update(this.cameraUnity, this.viewProjection, reversed)
    profiler.lap('terrain')
    this.hideSurface()
    this.props.setReach(this.pacer.reach)
    this.props.setLeast(this.pacer.least)
    this.props.update(this.camera, this.cameraUnity, isMoving)
    profiler.lap('props')
    this.loader?.update(this.cameraUnity, this.frustum)
    profiler.lap('loader')
    const volumes = this.loader?.volumes
    const hasVolumes = this.settings.environmentVolumes !== false
    volumes?.setOn(hasVolumes)
    volumes?.update(this.cameraUnity)
    this.loader?.lights.setHour(this.hour)
    this.loader?.lights.update(this.cameraUnity)
    const { x, y, z } = this.cameraUnity
    const type = volumes?.typeAt(x, y, z) ?? 0
    // Rooms under the sea are dry.
    const hasWater = this.showsWater || this.walking
    if (this.water) this.water.group.visible = hasWater && !this.isSurfaceHidden
    const isInWater = hasWater && this.field && type === 0 && y > this.ground.heightAt(x, z)
    this.environment.setCamera(hasVolumes ? type : 0, dt, isInWater ? Math.max(0, this.ground.waterAt(x, z) - y) : 0)
    this.environment.update(this.camera, this.controls.target, time, dt)
    this.water?.update(time, this.environment.waterLighting, this.frustum, volumes?.dry ?? [], this.cameraUnity)
    this.shared.rustWind.value.z = 1
    this.shared.rustWind.value.w = time
    profiler.lap('sky')

    // All main-thread streaming work shares one budget a frame, in order of what matters most:
    // programs for content about to show, then new geometry, roads and grass, then textures.
    const workStart = performance.now()
    const timeLeft = () => this.budget.timeLeft()
    this.budget.beginFrame(this.pacer.work(isMoving, !!this.loader && !this.loader.isListed))
    this.budget.run(WorkPriority.Compile)
    profiler.lap('compile')
    this.budget.run(WorkPriority.Geometry)
    profiler.lap('geometry')
    this.paths?.update(this.cameraUnity, this.frustum, timeLeft)
    profiler.lap('roads')
    this.grass?.update(this.cameraUnity, timeLeft)
    profiler.lap('grass')
    this.budget.run(WorkPriority.Texture)
    profiler.lap('textures')
    const work = performance.now() - workStart
    this.workTime += work
    const programList = this.renderer.info.programs ?? []
    const programs = programList.length
    this.tuning.update()
    this.gpuTimer.begin()
    this.renderer.info.reset()
    const shadowView = this.environment.updateShadow(this.walking ? this.camera.position : this.controls.target, this.camera.position, this.props.version)
    this.environment.movingShadows.prepare()
    if (shadowView && (this.props.updateCasters(shadowView) || !shadowView.isKept)) {
      this.environment.drawShadows()
      this.terrain?.caster.place(shadowView.center.x, shadowView.center.z, shadowView.radius)
    }
    const { sceneTarget } = this.post
    this.environment.updateClouds(this.settings.clouds, this.camera, time, this.canvasSize.x, this.canvasSize.y, sceneTarget)
    this.water?.beforeDraw(sceneTarget)
    this.renderer.setRenderTarget(this.post.sceneTarget)
    this.post.begin(this.camera)
    this.renderer.render(this.scene, this.camera)
    if (this.isInShadowPass) {
      this.isInShadowPass = false
      if (this.terrain) {
        this.terrain.caster.mesh.visible = false
      }
      this.props.endShadows()
      this.paths?.endShadows()
    }
    this.occlusion.capture(this.camera, this.water?.depthBehind ?? sceneTarget.depthTexture!, this.pacer.idle(frameStart) > 1000)
    const sceneCalls = this.renderer.info.render.calls
    const sceneTriangles = this.renderer.info.render.triangles
    const field = this.field
    const groundUnderCamera = field ? field.surfaceAt(this.camera.position.x, -this.camera.position.z) : this.controls.target.y
    this.post.render(this.camera, groundUnderCamera, this.environment.volumetricInput)
    this.onDrawn?.()
    this.gpuTimer.end()
    if (programList.length > programs) {
      // Built synchronously mid-render: name them, so a missed warm-up shows which variant it was.
      const late = (programList.slice(programs) as unknown as { name: string; cacheKey: string }[]).map(shaderLabel)
      profiler.programs(late.length, late)
    }
    profiler.lap('render')
    this.markers.update(this.camera, this.viewWidth, this.viewHeight, this.field)
    profiler.lap('markers')
    profiler.end()
    this.pacer.add(interval, performance.now() - frameStart, work, this.gpuTimer.takeLatest())

    this.frames++
    if (time - this.fpsTime >= 0.5) {
      this.stats = {
        fps: Math.round(this.frames / (time - this.fpsTime)),
        calls: sceneCalls,
        triangles: sceneTriangles,
        props: { ...this.props.stats },
        grass: { ...(this.grass?.stats ?? { cells: 0, instances: 0, batches: 0 }) },
        paths: { ...(this.paths?.stats ?? { chunks: 0, drawn: 0, geometries: 0 }) },
        memory: this.loader?.memory ?? { used: 0, budget: this.memoryBudget, reach: 1 },
        worstFrame: Math.round(this.worstFrame),
        work: Math.round((this.workTime / Math.max(1, this.frames)) * 10) / 10,
        queued: this.budget.queued,
        profile: { ...profiler.report(), gpu: this.gpuTimer.take() },
        scale: this.pacer.scale,
        reach: this.pacer.reach,
        least: this.pacer.least,
      }
      this.worstFrame = 0
      this.workTime = 0
      this.frames = 0
      this.fpsTime = time
    }
  }

  dispose() {
    this.disposed = true
    frameProfiler.stop()
    cancelAnimationFrame(this.frameHandle)
    this.resizeObserver.disconnect()
    this.clearWorld()
    this.player.dispose()
    this.others.dispose()
    this.ambience?.dispose()
    this.footsteps?.dispose()
    this.budget.dispose()
    this.gpuTimer.dispose()
    this.pacer.dispose()
    this.warmup.dispose()
    this.post.dispose()
    this.occlusion.dispose()
    this.impostors.dispose()
    this.markers.dispose()
    document.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('beforeunload', this.onLeave)
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock()
    }
    this.controls.dispose()
    this.environment.dispose()
    this.renderer.dispose()
    // Browsers keep only a few contexts alive, and drop the oldest when a page asks for more.
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLoss)
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
