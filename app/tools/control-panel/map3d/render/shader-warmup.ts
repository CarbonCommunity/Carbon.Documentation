import * as THREE from 'three'
import { type FrameBudget, WorkPriority } from './frame-budget'

/** The side three.js's shadow pass draws a material with (WebGLShadowMap's shadowSide table). */
const SHADOW_SIDE: Record<THREE.Side, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }

/** Each kind needs programs of its own. */
const kindOf = (object: THREE.Object3D) => ((object as THREE.InstancedMesh).isInstancedMesh ? 1 : (object as THREE.SkinnedMesh).isSkinnedMesh ? 2 : 0)

/**
 * Compiles the shader programs new objects need before they are first drawn. three.js otherwise
 * compiles (and links) on the first frame an object shows up, which stalls that frame; with
 * KHR_parallel_shader_compile, the driver builds programs in the background.
 *
 * Programs are keyed by material and by what changes the program variant (instancing, vertex
 * attributes), so each variant is warmed once; an object whose variant is already warm resolves at once.
 *
 * Shadow casters also need the shadow pass's depth program, which compiling the scene never builds: three.js
 * links it synchronously the first time the variant casts a shadow, a stall of ~100 ms per program
 * on Windows/ANGLE. So each caster also warms a stand-in depth material set up the way
 * WebGLShadowMap.getDepthMaterial sets its own; equal parameters make an equal program key, so the
 * shadow pass finds the program already built.
 */
export class ShaderWarmup {
  private readonly done = new Map<string, Promise<void>>()
  private readonly ids = new WeakMap<THREE.Material, number>()
  private nextId = 1
  /**
   * The shadow pass renders into a render target, which turns tone mapping off in the program key;
   * stand-ins are compiled with this bound so their key matches.
   */
  private readonly depthTarget = new THREE.WebGLRenderTarget(1, 1)
  /** Stand-in depth materials stay alive: disposing one would release (and delete) its program. */
  private readonly depthMaterials: THREE.Material[] = []

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly budget: FrameBudget
  ) {}

  private key(object: THREE.Mesh, material: THREE.Material) {
    const id = this.materialId(material)
    const attributes = object.geometry.attributes
    const color = attributes.color as THREE.BufferAttribute | undefined
    // The variant also depends on fog / lights / shadows, which only change on settings changes.
    return `${id}|${material.version}|${kindOf(object)}|${attributes.uv1 ? 1 : 0}|${attributes.tangent ? 1 : 0}|${color ? color.itemSize : 0}|${this.scene.fog ? 1 : 0}`
  }

  /** The shadow pass's depth material for this caster, or null if it casts no shadow. */
  private depthStandIn(mesh: THREE.Mesh, material: THREE.Material): { key: string; proxy: THREE.Mesh | null } | null {
    if (!this.renderer.shadowMap.enabled || !mesh.castShadow || !material.visible) {
      return null
    }
    const instanced = !!(mesh as THREE.InstancedMesh).isInstancedMesh
    const attributes = mesh.geometry.attributes
    const variant = `${kindOf(mesh)}|${attributes.uv1 ? 1 : 0}|${attributes.tangent ? 1 : 0}|${(attributes.color as THREE.BufferAttribute | undefined)?.itemSize ?? 0}|${(mesh as THREE.InstancedMesh).instanceColor ? 1 : 0}`
    let depth: THREE.Material
    let key: string
    if (mesh.customDepthMaterial) {
      depth = mesh.customDepthMaterial
      key = `depth|custom|${this.materialId(depth)}|${depth.version}|${variant}`
    } else {
      const source = material as THREE.MeshStandardMaterial
      const side = material.shadowSide ?? (this.renderer.shadowMap.type === THREE.VSMShadowMap ? material.side : SHADOW_SIDE[material.side])
      const alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest
      const map = source.map ?? null
      const alphaMap = source.alphaMap ?? null
      const displacement = source.displacementMap && source.displacementScale !== 0 ? source.displacementMap : null
      key = `depth|${side}|${map ? map.channel : -1}|${alphaMap ? alphaMap.channel : -1}|${displacement ? displacement.channel : -1}|${alphaTest > 0 ? 1 : 0}|${source.wireframe ? 1 : 0}|${variant}`
      if (this.done.has(key)) {
        return { key, proxy: null }
      }
      const m = new THREE.MeshDepthMaterial()
      m.side = side
      m.alphaTest = alphaTest
      m.map = map
      m.alphaMap = alphaMap
      m.displacementMap = displacement
      m.displacementScale = source.displacementScale ?? 1
      m.wireframe = !!source.wireframe
      this.depthMaterials.push(m)
      depth = m
    }
    if (this.done.has(key)) {
      return { key, proxy: null }
    }
    let proxy: THREE.Mesh
    if (instanced) {
      const batch = new THREE.InstancedMesh(mesh.geometry, depth, 1)
      batch.instanceColor = (mesh as THREE.InstancedMesh).instanceColor
      proxy = batch
    } else if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      const skinned = new THREE.SkinnedMesh(mesh.geometry, depth)
      skinned.bind((mesh as THREE.SkinnedMesh).skeleton, new THREE.Matrix4())
      proxy = skinned
    } else {
      proxy = new THREE.Mesh(mesh.geometry, depth)
    }
    return { key, proxy }
  }

  private materialId(material: THREE.Material) {
    let id = this.ids.get(material)
    if (id === undefined) {
      id = this.nextId++
      this.ids.set(material, id)
    }
    return id
  }

  /**
   * Builds the object's program and resolves once it is ready. three.js's own compileAsync only watches the
   * program a material was given last, so with a plain and an instanced one under way it can resolve too early.
   */
  private async compile(object: THREE.Object3D, isDepth: boolean) {
    // The scene renders into PostProcessing's HDR target (no tone mapping, linear output), so compile with
    // a target bound too: any target gives the same program key. The shadow pass draws with an empty scene
    // (no fog) but the scene's lights: lights stay, fog goes for the moment of the compile.
    const { renderer, scene } = this
    const previous = renderer.getRenderTarget()
    const fog = scene.fog
    renderer.setRenderTarget(this.depthTarget)
    if (isDepth) {
      scene.fog = null
    }
    const programs: { isReady(): boolean }[] = []
    try {
      for (const material of renderer.compile(object, this.camera, scene)) {
        const built = (renderer.properties.get(material) as { programs?: Map<string, { isReady(): boolean }> }).programs
        programs.push(...(built?.values() ?? []))
      }
    } finally {
      scene.fog = fog
      renderer.setRenderTarget(previous)
    }
    while (!programs.every((program) => program.isReady())) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  private warm(key: string, compile: () => Promise<unknown>) {
    let pending = this.done.get(key)
    if (!pending) {
      // Setting a program up (chunk expansion, onBeforeCompile, GL calls) costs a few ms of JS:
      // one per budget slot, so a burst of new materials is spread over frames.
      pending = this.budget
        .schedule(WorkPriority.Compile, compile)
        .then(() => undefined)
        // three.js then compiles the program when the object is first drawn.
        .catch(() => {})
      this.done.set(key, pending)
    }
    return pending
  }

  /** Resolves once every object's programs (its own, and its shadow's) are ready to draw without stalling. */
  prepare(objects: THREE.Object3D[]): Promise<void> {
    const waits: Promise<void>[] = []
    for (const object of objects) {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) {
        continue
      }
      for (const material of new Set([mesh.material].flat())) {
        if (!material.visible) {
          continue
        }
        // Compiling takes care of all the materials of a mesh at once. Those that are done cost nothing more.
        waits.push(
          this.warm(this.key(mesh, material), () => this.compile(mesh, false))
        )
        const shadow = this.depthStandIn(mesh, material)
        if (shadow) {
          const existing = this.done.get(shadow.key)
          const proxy = shadow.proxy
          if (existing || !proxy) {
            if (existing) waits.push(existing)
          } else {
            waits.push(
              this.warm(shadow.key, () => this.compile(proxy, true))
            )
          }
        }
      }
    }
    return waits.length === 0 ? Promise.resolve() : Promise.all(waits).then(() => undefined)
  }

  clear() {
    this.done.clear()
  }

  dispose() {
    this.done.clear()
    for (const m of this.depthMaterials) {
      m.dispose()
    }
    this.depthMaterials.length = 0
    this.depthTarget.dispose()
  }
}
