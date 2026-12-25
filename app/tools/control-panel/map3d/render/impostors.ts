import * as THREE from 'three'
import type { TerrainSharedUniforms } from '../../../rust-files/render/material-factory'
import { type FrameBudget, WorkPriority } from './frame-budget'

/** Pictures of a tree: this many directions around it, and this many heights to look from. */
const VIEWS = 8
const ROWS = 2
/** Elevation each row is taken from (radians), and where one takes over from the other. */
const ELEVATIONS = [0.12, 0.72]
const ROW_SWITCH = 0.42
/** Size of one picture (px). At the distance cards take over, a tree is about this tall on screen. */
const CELL = 128
/** Trees per texture array, and how many arrays there can be. */
const PAGE_LAYERS = 16
const MAX_PAGES = 10
/** Normals change less from pixel to pixel than colours do. */
const NORMAL_SCALE = 0.5
const LAYER_BYTES = Math.round(VIEWS * CELL * ROWS * CELL * 4 * (1 + NORMAL_SCALE * NORMAL_SCALE) * 1.34)
/** Cards take over at radius × this (m, at detail 1), and no closer than the minimum. */
const START_RADII = 16
const START_MIN = 70

/** One mesh part of a tree, in the prefab's own space. */
export interface ImpostorPart {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  matrix: THREE.Matrix4
  /** Resolves once the material's textures are in. */
  loaded: Promise<unknown>
}

/** A tree's pictures, shared by everything that draws that tree. */
export interface Impostor {
  ready: boolean
  users: number
  page: Page | null
  layer: number
  /** Middle of the tree in the prefab's space, and half the size of its card. */
  center: THREE.Vector3
  halfWidth: number
  halfHeight: number
  /** Distance from which cards draw instead of the model. */
  start: number
}

interface Page {
  albedo: THREE.WebGLArrayRenderTarget
  normal: THREE.WebGLArrayRenderTarget
  free: number[]
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardMaterial>
  /** Per card: centre and scale, then turn, half width, half height and layer. */
  data: THREE.InstancedInterleavedBuffer
  written: number
  hash: number
  uploaded: number
}

/** What the baker needs from the scene: draws only these objects, with the scene's own lights (so no new programs). */
export type BakeRender = (objects: THREE.Object3D[], camera: THREE.Camera) => void

const FLOATS = 8

const VERTEX = /* glsl */ `
attribute vec4 cardPlace;
attribute vec4 cardShape;
varying vec3 vCardUv0;
varying vec3 vCardUv1;
varying float vCardMix;
varying vec2 vCardTurn;
`

const VERTEX_PLACE = /* glsl */ `
vec3 cardCenter = vec3(cardPlace.xy, -cardPlace.z);
vec3 cardTo = normalize(cameraPosition - cardCenter);
vec3 cardRight = normalize(cross(vec3(0.0, 1.0, 0.0), cardTo));
vec3 cardUp = cross(cardTo, cardRight);
vec3 cardAt = cardCenter + (cardRight * position.x * cardShape.y + cardUp * position.y * cardShape.z) * cardPlace.w;
vec3 transformed = vec3(cardAt.xy, -cardAt.z);
float cardView = (atan(cardTo.x, cardTo.z) - cardShape.x) * ${(VIEWS / (Math.PI * 2)).toFixed(8)};
float cardFirst = floor(cardView);
float cardRow = asin(clamp(cardTo.y, -1.0, 1.0)) > ${ROW_SWITCH.toFixed(3)} ? 1.0 : 0.0;
vec2 cardUv = position.xy * 0.5 + 0.5;
vCardUv0 = vec3((mod(cardFirst, ${VIEWS}.0) + cardUv.x) / ${VIEWS}.0, (cardRow + cardUv.y) / ${ROWS}.0, cardShape.w);
vCardUv1 = vec3((mod(cardFirst + 1.0, ${VIEWS}.0) + cardUv.x) / ${VIEWS}.0, vCardUv0.y, cardShape.w);
vCardMix = smoothstep(0.35, 0.65, cardView - cardFirst);
vCardTurn = vec2(cos(cardShape.x), sin(cardShape.x));
`

const FRAGMENT = /* glsl */ `
uniform highp sampler2DArray cardAlbedo;
uniform highp sampler2DArray cardNormal;
varying vec3 vCardUv0;
varying vec3 vCardUv1;
varying float vCardMix;
varying vec2 vCardTurn;
`

const FRAGMENT_SURFACE = /* glsl */ `
vec4 cardColor = mix(texture(cardAlbedo, vCardUv0), texture(cardAlbedo, vCardUv1), vCardMix);
vec4 cardBent = mix(texture(cardNormal, vCardUv0), texture(cardNormal, vCardUv1), vCardMix);
// Background weighs nothing, so edges keep the tree's own colour.
float cardCover = max(cardColor.a, 1e-3);
vec3 cardTint = cardColor.rgb / cardCover;
diffuseColor.rgb = cardTint * cardTint;
diffuseColor.a = cardColor.a;
vec3 cardN = cardBent.xyz / max(cardBent.a, 1e-3) * 2.0 - 1.0;
cardN = vec3(cardN.x * vCardTurn.x + cardN.z * vCardTurn.y, cardN.y, cardN.z * vCardTurn.x - cardN.x * vCardTurn.y);
`

/**
 * Far-away trees drawn as cards: every tree is photographed once from a few sides (colour and normals), with
 * its own model and materials, and from some distance on a single quad per tree shows the picture that fits
 * the direction it is seen from. All of them take a handful of draws, instead of thousands of triangles each.
 */
export class Impostors {
  readonly group = new THREE.Group()
  private readonly pages: Page[] = []
  private readonly items = new Map<string, Impostor>()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  private disposed = false
  /** Tells the owner that a tree's cards can draw now. */
  onReady: () => void = () => {}

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly shared: TerrainSharedUniforms,
    private readonly budget: FrameBudget,
    private readonly render: BakeRender,
    /** Compiles what these need, in the background. */
    private readonly prepare: (objects: THREE.Object3D[]) => Promise<void>
  ) {
    this.group.name = 'Tree cards'
  }

  get bytes() {
    return this.pages.length * PAGE_LAYERS * LAYER_BYTES
  }

  /** The cards of a tree, made if they aren't there yet. at: where one of them stands (its colours depend on the biome). */
  acquire(key: string, parts: ImpostorPart[], at: THREE.Vector3): Impostor {
    let item = this.items.get(key)
    if (!item) {
      const box = new THREE.Box3()
      const partBox = new THREE.Box3()
      for (const { geometry, matrix } of parts) {
        if (!geometry.boundingBox) {
          geometry.computeBoundingBox()
        }
        box.union(partBox.copy(geometry.boundingBox!).applyMatrix4(matrix))
      }
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const halfWidth = Math.hypot(size.x, size.z) * 0.5 * 0.86
      const halfHeight = Math.hypot(size.y * 0.5, halfWidth * 0.35)
      item = { ready: false, users: 0, page: null, layer: -1, center, halfWidth, halfHeight, start: Math.max(START_MIN, Math.max(halfWidth, halfHeight) * START_RADII) }
      this.items.set(key, item)
      this.bake(key, item, parts, at.clone()).catch(() => {})
    }
    item.users++
    return item
  }

  release(key: string) {
    const item = this.items.get(key)
    if (!item || --item.users > 0) {
      return
    }
    this.items.delete(key)
    item.ready = false
    item.page?.free.push(item.layer)
  }

  private takeLayer(): { page: Page; layer: number } | null {
    let page = this.pages.find((p) => p.free.length > 0)
    if (!page) {
      if (this.pages.length >= MAX_PAGES) {
        return null
      }
      page = this.createPage()
      this.pages.push(page)
    }
    return { page, layer: page.free.pop()! }
  }

  private createPage(): Page {
    const target = (scale: number) => {
      const t = new THREE.WebGLArrayRenderTarget(VIEWS * CELL * scale, ROWS * CELL * scale, PAGE_LAYERS, { depthBuffer: true })
      t.texture.minFilter = THREE.LinearMipmapLinearFilter
      t.texture.magFilter = THREE.LinearFilter
      // Made by hand once a tree is done, not after each of its pictures.
      t.texture.generateMipmaps = false
      t.scissorTest = true
      return t
    }
    const albedo = target(1)
    const normal = target(NORMAL_SCALE)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.instanceCount = 0
    const material = new THREE.MeshStandardMaterial({ name: 'Tree cards', roughness: 0.85, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.4 })
    material.alphaToCoverage = true
    material.customProgramCacheKey = () => 'tree-cards'
    material.onBeforeCompile = (shader) => {
      shader.uniforms.cardAlbedo = { value: albedo.texture }
      shader.uniforms.cardNormal = { value: normal.texture }
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX}`).replace('#include <begin_vertex>', VERTEX_PLACE)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
        .replace('#include <map_fragment>', FRAGMENT_SURFACE)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(cardN, 0.0)).xyz);')
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  // Light through the leaves, as the trees' own materials have it.
  vec3 cardL = directionalLights[ 0 ].direction;
  float cardThrough = saturate(dot(-normal, cardL)) + pow(saturate(dot(-geometryViewDir, cardL)), 6.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[ 0 ].color * cardThrough * RECIPROCAL_PI;
}
#endif`
        )
    }
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.visible = false
    const page: Page = { albedo, normal, free: Array.from({ length: PAGE_LAYERS }, (_, i) => PAGE_LAYERS - 1 - i), mesh, data: null!, written: 0, hash: 0, uploaded: 0 }
    this.allocate(page, 1024)
    this.group.add(mesh)
    return page
  }

  private allocate(page: Page, capacity: number) {
    const array = new Float32Array(capacity * FLOATS)
    if (page.data) {
      array.set(page.data.array as Float32Array)
    }
    page.data = new THREE.InstancedInterleavedBuffer(array, FLOATS, 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer
    // three.js keeps an attribute's buffer for as long as its geometry lives, so a new one needs a new geometry.
    const old = page.mesh.geometry
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.index = old.index
    geometry.setAttribute('position', old.attributes.position)
    geometry.setAttribute('normal', old.attributes.normal)
    geometry.setAttribute('cardPlace', new THREE.InterleavedBufferAttribute(page.data, 4, 0))
    geometry.setAttribute('cardShape', new THREE.InterleavedBufferAttribute(page.data, 4, 4))
    geometry.instanceCount = 0
    page.mesh.geometry = geometry
    page.uploaded = 0
    old.dispose()
  }

  private async bake(key: string, item: Impostor, parts: ImpostorPart[], at: THREE.Vector3) {
    await Promise.all(parts.map((part) => part.loaded))
    const isGone = () => this.disposed || this.items.get(key) !== item
    if (isGone()) {
      return
    }
    const place = this.takeLayer()
    if (!place) {
      return
    }
    item.page = place.page
    item.layer = place.layer
    const stand = new THREE.Matrix4().makeTranslation(at.x, at.y, at.z)
    const objects = parts.map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, 1)
      mesh.setMatrixAt(0, new THREE.Matrix4().multiplyMatrices(stand, part.matrix))
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      return mesh
    })
    await this.prepare([...objects, place.page.mesh])
    const middle = item.center.clone().applyMatrix4(stand)
    middle.z *= -1
    for (const [target, mode] of [
      [place.page.albedo, 1],
      [place.page.normal, 2],
    ] as const) {
      for (let row = 0; row < ROWS; row++) {
        await this.budget.schedule(WorkPriority.Compile, () => !isGone() && this.photograph(item, objects, middle, target, mode, row))
      }
    }
    for (const object of objects) {
      object.dispose()
    }
    if (isGone()) {
      return
    }
    await this.budget.schedule(WorkPriority.Compile, () => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext
      for (const { texture } of [place.page.albedo, place.page.normal]) {
        const handle = (this.renderer.properties.get(texture) as { __webglTexture?: WebGLTexture }).__webglTexture
        if (handle) {
          this.renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, handle)
          gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
        }
      }
    })
    if (!isGone()) {
      item.ready = true
      this.onReady()
    }
  }

  /** One row of a tree's pictures. */
  private photograph(item: Impostor, objects: THREE.Object3D[], middle: THREE.Vector3, target: THREE.WebGLArrayRenderTarget, mode: number, row: number) {
    const { renderer, camera } = this
    const width = target.width / VIEWS
    const height = target.height / ROWS
    const reach = Math.max(item.halfWidth, item.halfHeight) * 3
    camera.left = -item.halfWidth
    camera.right = item.halfWidth
    camera.top = item.halfHeight
    camera.bottom = -item.halfHeight
    camera.near = reach * 0.05
    camera.far = reach * 2
    camera.updateProjectionMatrix()
    const elevation = ELEVATIONS[row]
    const previous = renderer.getRenderTarget()
    const clear = renderer.getClearColor(new THREE.Color())
    const alpha = renderer.getClearAlpha()
    renderer.setClearColor(0x000000, 0)
    this.shared.rustBake.value = mode
    const wind = this.shared.rustWind.value.z
    this.shared.rustWind.value.z = 0
    for (let view = 0; view < VIEWS; view++) {
      const angle = (view / VIEWS) * Math.PI * 2
      camera.position.set(Math.sin(angle) * Math.cos(elevation), Math.sin(elevation), Math.cos(angle) * Math.cos(elevation)).multiplyScalar(reach).add(middle)
      camera.lookAt(middle)
      camera.updateMatrixWorld()
      target.viewport.set(view * width, row * height, width, height)
      target.scissor.copy(target.viewport)
      renderer.setRenderTarget(target, item.layer)
      renderer.clear()
      this.render(objects, camera)
    }
    this.shared.rustBake.value = 0
    this.shared.rustWind.value.z = wind
    renderer.setClearColor(clear, alpha)
    renderer.setRenderTarget(previous)
  }

  begin() {
    for (const page of this.pages) {
      page.written = 0
      page.hash = 2166136261
    }
  }

  /** Room for this many more cards of the tree; they go in at the returned index (× FLOATS). */
  reserve(item: Impostor, count: number): { array: Float32Array; at: number } {
    const page = item.page!
    let capacity = page.data.count
    if (page.written + count > capacity) {
      while (capacity < page.written + count) {
        capacity *= 2
      }
      this.allocate(page, capacity)
    }
    return { array: page.data.array as Float32Array, at: page.written }
  }

  wrote(item: Impostor, count: number, hash: number) {
    const page = item.page!
    page.written += count
    page.hash = Math.imul(page.hash ^ hash, 16777619) + count
  }

  end() {
    let cards = 0
    for (const page of this.pages) {
      cards += page.written
      page.mesh.visible = page.written > 0
      page.mesh.geometry.instanceCount = page.written
      if (page.written > 0 && page.hash !== page.uploaded) {
        page.uploaded = page.hash
        page.data.clearUpdateRanges()
        page.data.addUpdateRange(0, page.written * FLOATS)
        page.data.needsUpdate = true
      }
    }
    return cards
  }

  /** Gives back all cards. Each of their pages takes a lot of graphics memory, also when no tree uses it anymore. */
  clear() {
    for (const page of this.pages) {
      page.albedo.dispose()
      page.normal.dispose()
      page.mesh.geometry.dispose()
      page.mesh.material.dispose()
    }
    this.group.clear()
    this.pages.length = 0
    this.items.clear()
  }

  dispose() {
    this.disposed = true
    this.clear()
  }
}
