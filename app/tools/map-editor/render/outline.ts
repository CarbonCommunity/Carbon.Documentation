import * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'
import { TERRAIN_GLSL, terrainUniforms } from '../../control-panel/map3d/render/terrain-renderer'
import { Boxes, type BoxWriter } from './boxes'
import { Crowd } from './crowd'

/** How strong the outline is where something is in front of it, or it is in the ground. */
const DIM = 0.28

const MASK_VERTEX = /* glsl */ `
#ifdef CUT_OUT
  #ifdef SECOND_UV
    attribute vec2 uv1;
  #endif
  uniform mat3 mapPlace;
  varying vec2 vMapUv;
#endif
varying vec3 vAt;
varying float vFar;
void main() {
  vec4 at = vec4(position, 1.0);
#ifdef USE_INSTANCING
  at = instanceMatrix * at;
#endif
  at = modelMatrix * at;
  vAt = vec3(at.xy, -at.z);
  at = viewMatrix * at;
  vFar = -at.z;
#ifdef CUT_OUT
  #ifdef SECOND_UV
    vMapUv = (mapPlace * vec3(uv1, 1.0)).xy;
  #else
    vMapUv = (mapPlace * vec3(uv, 1.0)).xy;
  #endif
#endif
  gl_Position = projectionMatrix * at;
}`

/** Red: it is there. Green: nothing is in front of it. Blue: it is above the ground. */
const MASK_FRAGMENT = /* glsl */ `
${TERRAIN_GLSL}
uniform highp sampler2D tDepth;
uniform sampler2D tHoles;
uniform bool hasHoles;
uniform bool isCameraAbove;
uniform vec2 canvasSize;
uniform vec3 unproject; // what depth is turned into metres with
varying vec3 vAt;
varying float vFar;
#ifdef CUT_OUT
  uniform sampler2D map;
  varying vec2 vMapUv;
#endif
void main() {
#ifdef CUT_OUT
  if (texture2D(map, vMapUv).a < CUT_OUT) discard;
#endif
  float seen = unproject.z / (texture2D(tDepth, gl_FragCoord.xy / canvasSize).r * unproject.x + unproject.y);
  // The map may draw a coarser model from farther away.
  bool isFree = seen < 0.0 || vFar < seen + 0.03 + vFar * 0.004;
  vec2 onMap = (vAt.xz - terrainRect.xy) / terrainRect.zw;
  bool hasGround = isCameraAbove && onMap == clamp(onMap, 0.0, 1.0) && !(hasHoles && texture2D(tHoles, onMap).r < 0.5);
  float below = hasGround ? terrainHeight(vAt.xz) - vAt.y : -1.0;
  // Just below the ground is too close to it for the depth to tell.
  if (below > 0.0 && below < 0.1 + vFar * 0.02) isFree = false;
  gl_FragColor = vec4(1.0, isFree ? 1.0 : 0.0, below > 0.0 ? 0.0 : 1.0, 1.0);
}`

const EDGE_FRAGMENT = /* glsl */ `
uniform sampler2D tMask;
uniform vec2 canvasSize;
uniform vec3 color;
uniform float width;
uniform bool isCalm;
void main() {
  vec2 at = gl_FragCoord.xy;
  vec4 here = texture2D(tMask, at / canvasSize);
  float most = 0.0, low = 1.0, high = 0.0;
  vec3 all = here.rgb;
  for (int i = 0; i < 16; i++) {
    float turn = float(i) * 0.7853982 + (i < 8 ? 0.0 : 0.3926991);
    vec4 there = texture2D(tMask, (at + vec2(cos(turn), sin(turn)) * width * (i < 8 ? 1.0 : 0.55)) / canvasSize);
    most = max(most, there.r);
    all += there.rgb;
    if (there.r > 0.9) { low = min(low, there.b); high = max(high, there.b); }
  }
  if (all.r < 0.01) discard;
  float free = all.g / all.r;
  float edge = most * (1.0 - here.r);
  if (edge > 0.0) {
    // Not around every gap between leaves, only where there is some room.
    float room = 0.0;
    for (int i = 0; i < 8; i++) {
      float turn = float(i) * 0.7853982;
      room += 1.0 - texture2D(tMask, (at + vec2(cos(turn), sin(turn)) * width * 4.0) / canvasSize).r;
    }
    edge *= smoothstep(0.2, 0.45, room / 8.0);
  }
  // Where it goes into the ground.
  float line = here.r > 0.9 && !isCalm ? clamp(high - low, 0.0, 1.0) * smoothstep(0.1, 0.35, free) : 0.0;
  gl_FragColor = vec4(color, max(edge * mix(${DIM}, 1.0, smoothstep(0.0, 0.5, free)), line) * (isCalm ? 0.75 : 1.0));
  if (gl_FragColor.a < 0.01) discard;
  #include <colorspace_fragment>
}`

/** Lines around the edges of objects themselves, drawn over the finished picture. They are faint where the object can't be seen. */
export class Outlines {
  private readonly marks: Mark[] = []
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) })
  private readonly scene = new THREE.Scene()
  private readonly root = new THREE.Group()
  private readonly quad = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera()
  private readonly size = new THREE.Vector2()
  private readonly clearColor = new THREE.Color()
  /** The same for everything that goes into the mask. */
  private readonly shared: Record<string, THREE.IUniform> = {
    tTerrainHeight: { value: null },
    terrainHeightRes: { value: 1 },
    terrainRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    tDepth: { value: null },
    tHoles: { value: null },
    hasHoles: { value: false },
    isCameraAbove: { value: true },
    canvasSize: { value: this.size },
    unproject: { value: new THREE.Vector3() },
  }
  private readonly edges = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    uniforms: { tMask: { value: this.target.texture }, canvasSize: { value: this.size }, color: { value: new THREE.Color() }, width: { value: 2 }, isCalm: { value: false } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: EDGE_FRAGMENT,
  })
  private readonly plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.edges)

  constructor(private readonly map: MapScene) {
    this.root.matrixAutoUpdate = false
    this.scene.add(this.root)
    this.plane.frustumCulled = false
    this.quad.add(this.plane)
  }

  /** Those made first lie below the others. */
  add(color: string, width = 2) {
    const mark = new Mark(color, width, (held) => this.masked(held))
    this.marks.push(mark)
    this.root.add(mark.group)
    return mark
  }

  /** Call once the picture is finished. */
  readonly draw = () => {
    const shown = this.marks.filter((x) => x.isDrawn)
    const { renderer, camera, field, depthTexture } = this.map
    if (!shown.length || !field) return
    const { shared, target, size } = this
    renderer.getDrawingBufferSize(size)
    if (target.width !== size.x || target.height !== size.y) {
      Object.assign(target.depthTexture!.image, { width: size.x, height: size.y })
      target.setSize(size.x, size.y)
    }
    const { tTerrainHeight, terrainHeightRes, terrainRect } = terrainUniforms(field)
    shared.tTerrainHeight.value = tTerrainHeight.value
    shared.terrainHeightRes.value = terrainHeightRes.value
    shared.terrainRect.value.copy(terrainRect.value)
    shared.tDepth.value = depthTexture
    shared.tHoles.value = field.alphaTexture
    shared.hasHoles.value = !!field.alphaTexture
    const { x, y, z } = camera.position
    shared.isCameraAbove.value = y > field.heightAt(x, -z)
    const { elements } = camera.projectionMatrix
    if (camera.reversedDepth) shared.unproject.value.set(1, elements[10], elements[14])
    else shared.unproject.value.set(2, elements[10] - 1, elements[14])
    this.root.matrix.copy(this.map.root.matrixWorld)

    const before = renderer.getRenderTarget()
    const { autoClear } = renderer
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clearColor)
    renderer.setClearColor(0, 0)
    for (const mark of shown) {
      for (const other of this.marks) other.group.visible = other === mark
      renderer.autoClear = true
      renderer.setRenderTarget(target)
      renderer.render(this.scene, camera)
      this.edges.uniforms.color.value.copy(mark.color)
      this.edges.uniforms.width.value = mark.width * (mark.isCalm ? 0.7 : 1) * renderer.getPixelRatio()
      this.edges.uniforms.isCalm.value = mark.isCalm
      renderer.autoClear = false
      renderer.setRenderTarget(null)
      renderer.render(this.quad, this.camera)
    }
    renderer.setClearColor(this.clearColor, alpha)
    renderer.autoClear = autoClear
    renderer.setRenderTarget(before)
  }

  /** Has it drawn into the mask, not the way it looks. Null when there is nothing of it to draw. */
  private masked(held: HeldShape): HeldShape | null {
    const made = new Map<THREE.Material, THREE.ShaderMaterial>()
    const meshes: THREE.Mesh[] = []
    held.object.traverse((x) => (x as THREE.Mesh).isMesh && meshes.push(x as THREE.Mesh))
    const all = meshes.flatMap((x) => x.material).filter((x) => x.visible)
    if (!all.length) return null
    // Dirt and signs on it aren't its own shape, unless that is all there is.
    const isSolid = all.some((x) => !x.transparent)
    const mask = (material: THREE.Material) => {
      const known = made.get(material)
      if (known) return known
      const { map, alphaTest } = material as THREE.MeshStandardMaterial
      const isCut = alphaTest > 0 && !!map
      const own = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        visible: material.visible && !(isSolid && material.transparent),
        defines: isCut ? { CUT_OUT: alphaTest.toFixed(3), ...(map.channel === 1 ? { SECOND_UV: '' } : {}) } : {},
        uniforms: { ...this.shared, ...(isCut ? { map: { value: map }, mapPlace: { value: map.matrix } } : {}) },
        vertexShader: MASK_VERTEX,
        fragmentShader: MASK_FRAGMENT,
      })
      if (isCut) {
        // Pictures come later, and in several sizes.
        own.onBeforeRender = () => {
          const { map } = material as THREE.MeshStandardMaterial
          if (!map) return
          if (map.matrixAutoUpdate) map.updateMatrix()
          own.uniforms.map.value = map
          own.uniforms.mapPlace.value = map.matrix
          own.uniformsNeedUpdate = true
        }
      }
      made.set(material, own)
      return own
    }
    for (const mesh of meshes) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(mask) : mask(mesh.material)
    return {
      ...held,
      release: () => {
        held.release()
        for (const x of made.values()) x.dispose()
      },
    }
  }

  dispose() {
    for (const mark of this.marks) mark.dispose()
    this.target.depthTexture?.dispose()
    this.target.dispose()
    this.edges.dispose()
    this.plane.geometry.dispose()
  }
}

export type HoldLook = (look: string, count: number, first: number) => Promise<HeldShape | null>

/** Objects that stand out: by their own edges, or by a box around those that have none. */
export class Mark {
  readonly color: THREE.Color
  readonly group = new THREE.Group()
  readonly boxes: Boxes
  /** Thinner, and not where each part of it stands on the ground: there is a lot to see in a whole monument. */
  isCalm = false
  private crowd: Crowd | null = null
  /** What the crowd is made of, or will be. */
  private looks: (string | undefined)[] | null = null
  private write: BoxWriter | null = null
  private count = 0
  private readonly spare = new THREE.Matrix4()

  constructor(
    color: string,
    readonly width: number,
    private readonly masked: (held: HeldShape) => HeldShape | null
  ) {
    this.color = new THREE.Color(color)
    this.boxes = new Boxes(color, width)
  }

  get isDrawn() {
    return !!this.crowd
  }

  /** `write` says where each one is and how large. Without `looks`, or where nothing of one can be drawn, it gets a box. */
  set(count: number, write: BoxWriter, looks: (string | undefined)[] | null, hold: HoldLook) {
    this.count = count
    this.write = write
    if (!looks) {
      this.drop()
      return this.boxes.set(count, write)
    }
    const { looks: last } = this
    if (last && last.length === looks.length && last.every((x, i) => x === looks[i])) return this.place()
    this.drop()
    this.boxes.clear()
    this.looks = looks
    void Crowd.of(looks, async (...args) => {
      const held = await hold(...args)
      const masked = held && this.masked(held)
      if (held && !masked) held.release()
      return masked
    }).then((crowd) => {
      if (this.looks !== looks) return crowd.release()
      this.crowd = crowd
      this.place()
      void crowd.add(this.group)
    })
  }

  private place() {
    const { crowd, write, count } = this
    if (!crowd || !write) return
    const matrices = Array.from({ length: count }, (_, i) => {
      write(i, this.spare)
      return this.spare.clone()
    })
    crowd.place(matrices)
    const drawn = new Set(crowd.indices)
    const rest = matrices.flatMap((_, i) => (drawn.has(i) ? [] : [i]))
    if (rest.length) this.boxes.set(rest.length, (i, matrix) => write(rest[i], matrix))
    else this.boxes.clear()
  }

  private drop() {
    this.looks = null
    this.crowd?.release()
    this.crowd = null
  }

  clear() {
    this.drop()
    this.boxes.clear()
  }

  dispose() {
    this.clear()
    this.boxes.dispose()
  }
}
