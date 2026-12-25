import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import { createTexture, detectCaps } from '../../../rust-files/render/gpu-textures'
import { createTerrainSharedUniforms, MaterialFactory } from '../../../rust-files/render/material-factory'
import { type MeshData, packColors } from '../../../rust-files/unity/mesh'
import type { RenderItem } from '../../../rust-files/unity/scene-extract'
import { B } from '../../model/layers'
import { randomFrom } from '../../terrain/noise'
import { ACROSS, APART, type Cards, HEIGHTS, KINDS, LOWEST } from './cards'
import { LIT, type Light } from './light'

const GROWN = 'assets/bundled/prefabs/autospawn/resource/'
const DECOR = 'assets/bundled/prefabs/autospawn/decor/'
const from = (folder: string, ...names: string[]) => names.map((x) => `${folder}/${x}.prefab`)

/** What grows and lies in each biome. The last ones are icebergs. */
const TREES: Record<number, string[]> = {
  [B.Arid]: [...from(`${GROWN}v3_arid_forest`, 'palm_tree_med_a_entity', 'palm_tree_short_b_entity', 'palm_tree_tall_a_entity'), ...from(`${GROWN}v3_arid_cactus`, 'cactus-1', 'cactus-4')],
  [B.Temperate]: [...from(`${GROWN}v3_temp_forest`, 'american_beech_a', 'american_beech_b', 'birch_big_temp'), ...from(`${GROWN}v3_temp_forest_pine`, 'douglas_fir_a', 'pine_a'), ...from(`${GROWN}v3_temp_field`, 'oak_e')],
  [B.Tundra]: from(`${GROWN}v3_tundra_forest`, 'birch_big_tundra', 'birch_large_tundra', 'douglas_fir_b', 'pine_c', 'pine_dead_b'),
  [B.Arctic]: from(`${GROWN}v3_arctic_forest`, 'douglas_fir_a_snow', 'douglas_fir_b_snow', 'pine_a_snow', 'pine_dead_snow_a'),
  [B.Jungle]: from(`${GROWN}v3_jungle_forest`, 'hura_crepitans_a', 'mauritia_flexuosa_l', 'schizolobium_a', 'trumpet_tree_a'),
}
const ROCKS = from(`${DECOR}v3_rock_formations`, 'rock_formation_medium_a', 'rock_formation_medium_c')
const ARID_ROCKS = from(`${DECOR}v3_arid_rock_formations`, 'formation_medium_arid_a', 'formation_medium_arid_b')
const ICEBERGS = from(`${DECOR}iceberg`, 'iceberg_1', 'iceberg_2', 'iceberg_3', 'iceberg_4', 'iceberg_5')

/** Seen from further away than this (m), so prefabs come with few triangles. */
const AWAY = 300
/** Trees and rocks keep the look they have closer, as they get photographed. Cactuses and small rocks aren't there at all further out. */
const CARD_AWAY = 100
const LOADS_AWAY = 150
/** Longest side of the textures (px). Nothing here gets large. */
const TEXTURES = 256
/** One picture (px). */
const CELL = 128

/** Something that stands on another prefab, in metres. */
interface Load {
  path: string
  at: [number, number, number]
  /** Around itself, in radians. */
  turn?: number
}

/** The game puts containers on the cargo ship's deck when it comes, so its prefab has none. */
export function containers(): Load[] {
  const box = (name: string) => `assets/content/props/shipping_containers/shipping_container_${name}.prefab`
  const long = ['900_b_navy', '900_b_white', '900_b_mossy']
  const short = ['300_a_red', '300_a_blue', '300_a_yellow', '300_a_green', '300_a_red']
  const random = randomFrom(5)
  const list: Load[] = []
  for (let row = 0; row < 7; row++) for (let side = -2; side <= 2; side++) {
    const high = Math.floor(random() * 3.6)
    for (let k = 0; k < high; k++) {
      const [x, y, z] = [side * 3.1, 9.6 + k * 3, 50 - row * 12.4]
      if (random() < 0.4) list.push({ path: box(long[Math.floor(random() * long.length)]), at: [x, y, z], turn: Math.PI / 2 })
      else {
        const path = box(short[Math.floor(random() * short.length)])
        for (let i = 0; i < 4; i++) list.push({ path, at: [x, y, z - 4.5 + i * 3] })
      }
    }
  }
  return list
}

export interface Model {
  group: THREE.Group
  /** What turns by itself: the rotors. */
  rotors: { group: THREE.Group; isRear: boolean }[]
  box: THREE.Box3
}

/** Time in each frame for all of this (ms). The page has to stay smooth meanwhile. */
const SHARE = 4

/** Hands out a bit of time in every frame, so nothing here holds up the page. */
class Pace {
  private until = 0
  private next: Promise<void> | null = null

  /** Goes on right away while there is time left in this frame, or else in one of the next. */
  async turn() {
    while (performance.now() >= this.until) await (this.next ??= this.frame())
  }

  /** For what takes long by itself: the first thing in a frame, and the last. */
  async alone<T>(run: () => T) {
    const { until } = this
    do await (this.next ??= this.frame())
    while (this.until === until || performance.now() >= this.until)
    this.until = 0
    return run()
  }

  private frame() {
    return new Promise<void>((resolve) => {
      const go = () => {
        cancelAnimationFrame(frame)
        clearTimeout(timer)
        this.until = performance.now() + SHARE
        this.next = null
        resolve()
      }
      const frame = requestAnimationFrame(go)
      // Pages in the background have no frames.
      const timer = setTimeout(go, 100)
    })
  }
}

/** Colors of the game's own materials in the light of the model. */
const IN_THIS_LIGHT = /* glsl */ `
if (rustBake < 0.5) {
  vec3 ownFace = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 ownPlace = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  vec3 ownColor = diffuseColor.rgb * mix(0.5, 1.0, rustSurf.occlusion);
  gl_FragColor = vec4(finish(ownColor * (sun * max(dot(ownFace, toSun), 0.0) + around(ownFace)) + min(rustSurf.emission, vec3(1.5)) * night, ownPlace), diffuseColor.a);
}
if ( rustBake > 0.5 ) {
  // Roots, and what is under water, would show in front of the ground.
  if ((cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz).y < -0.05) discard;`

interface Part {
  item: RenderItem
  /** 0 is all that stands still, 1 the main or front rotor, 2 the other one. */
  rotor: number
}

/** Reads what the start screen shows out of Rust's files. */
export class Models {
  private readonly shared = createTerrainSharedUniforms()
  private readonly materials: MaterialFactory
  private readonly made: { dispose(): void }[] = []
  private readonly scene = new THREE.Scene()
  private readonly pace = new Pace()
  private compiling: Promise<unknown> = Promise.resolve()
  private isGone = false

  /** page: the scene all of it ends up in. */
  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly client: AssetClient, private readonly light: Light, private readonly page: THREE.Scene) {
    const caps = detectCaps(renderer)
    const textures = new Map<string, Promise<THREE.Texture | null>>()
    this.materials = new MaterialFactory(
      (key, linear) => {
        const id = `${key}|${linear}`
        let loaded = textures.get(id)
        if (!loaded) {
          loaded = client.texture(key, TEXTURES).then(async (data) => {
            await this.pace.turn()
            const texture = data && createTexture(data, caps, { linear })
            if (texture && this.isGone) texture.dispose()
            else if (texture) {
              this.made.push(texture)
              renderer.initTexture(texture)
            }
            return texture
          }).catch(() => null)
          textures.set(id, loaded)
        }
        return loaded
      },
      this.shared,
      false,
      caps.maxTextures
    )
  }

  /** A prefab the way it looks from far away, in metres and with its front to -z. Null when the files don't have it. */
  async read(path: string, away = AWAY, biome = B.Temperate as number, loads: Load[] = []): Promise<Model | null> {
    const template = await this.client.prefab(path).catch(() => null)
    if (!template || this.isGone) return null
    const bit = 1 << biome
    const isShown = (x: RenderItem, away: number) => !x.isGlow && !x.isShadowOnly && x.lodMin <= away && x.lodMax > away && (x.hlodMax ?? Infinity) > away && (!x.biome || (x.biome & bit) !== 0)
    // Only with the objects of the prefab it is known what is a rotor.
    const named = /helicopter|ch47/.test(path) ? await this.client.prefab(path, true).catch(() => null) : null
    const parts = template.items.flatMap((item, i): Part[] => {
      if (!isShown(item, away)) return []
      const name = named?.items.length === template.items.length ? named.nodes?.[named.items[i].node ?? -1]?.path ?? '' : ''
      return [{ item, rotor: !/rotor(?!pivot)|propellor/i.test(name) ? 0 : /rear|back/i.test(name) ? 2 : 1 }]
    })
    const loaded = await Promise.all([...new Set(loads.map((x) => x.path))].map(async (x) => [x, await this.client.prefab(x).catch(() => null)] as const)).then((x) => new Map(x))
    for (const { path: own, at, turn = 0 } of loads) {
      const place = new THREE.Matrix4().makeRotationY(turn).setPosition(...at)
      for (const item of loaded.get(own)?.items ?? []) {
        if (isShown(item, LOADS_AWAY)) parts.push({ item: { ...item, matrix: new THREE.Matrix4().fromArray(item.matrix).premultiply(place).toArray() }, rotor: 0 })
      }
    }
    const keys = [...new Set(parts.map((x) => x.item.mesh))]
    const used = [...new Set(parts.flatMap((x) => x.item.materials.filter((m) => m !== null)))]
    const [meshes, materials] = await Promise.all([
      Promise.all(keys.map(async (key) => [key, await this.client.mesh(key).catch(() => null)] as const)).then((x) => new Map(x)),
      Promise.all(used.map(async (key) => [key, await this.material(key)] as const)).then((x) => new Map(x)),
    ])
    if (this.isGone) return null
    const model: Model = { group: new THREE.Group(), rotors: [], box: new THREE.Box3() }
    for (const rotor of [0, 1, 2]) {
      const group = rotor ? new THREE.Group() : model.group
      const joined = new Map<THREE.Material, Joined>()
      for (const { item, rotor: own } of parts) {
        const mesh = own === rotor && meshes.get(item.mesh)
        if (!mesh) continue
        for (const [i, x] of mesh.submeshes.entries()) {
          const material = item.materials[i] && materials.get(item.materials[i])
          if (!material) continue
          await this.pace.turn()
          if (!joined.has(material)) joined.set(material, new Joined())
          joined.get(material)!.add(mesh, x, item.matrix)
        }
      }
      if (!joined.size) continue
      const shapes: [THREE.Material, THREE.BufferGeometry][] = []
      for (const [material, x] of joined) {
        await this.pace.turn()
        shapes.push([material, x.done()])
      }
      if (this.isGone) return null
      const box = new THREE.Box3()
      for (const [, shape] of shapes) box.union(shape.boundingBox!)
      model.box.union(box)
      if (rotor) {
        // Around their own middle.
        const middle = box.getCenter(group.position)
        for (const [, shape] of shapes) shape.translate(-middle.x, -middle.y, -middle.z)
        model.rotors.push({ group, isRear: rotor === 2 && box.max.x - box.min.x < box.max.z - box.min.z })
        model.group.add(group)
      }
      for (const [material, shape] of shapes) {
        const mesh = new THREE.Mesh(shape, material)
        mesh.renderOrder = material.transparent ? 4 : 2
        mesh.frustumCulled = false
        group.add(mesh)
        this.made.push(shape)
      }
    }
    return model.box.isEmpty() ? null : model
  }

  private async material(key: string) {
    const known = this.materials.has(key)
    const data = known ? null : await this.client.material(key).catch(() => null)
    if (this.isGone) return null
    const isNew = !this.materials.has(key)
    const entry = this.materials.get(key, data)
    if (!entry) return null
    const { material } = entry
    if (isNew) {
      const { onBeforeCompile, customProgramCacheKey } = material
      const { uniforms } = this.light
      const name = `diorama:${customProgramCacheKey.call(material)}`
      material.customProgramCacheKey = () => name
      material.onBeforeCompile = (shader, renderer) => {
        onBeforeCompile.call(material, shader, renderer)
        Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${LIT}\nvoid main() {`).replace('if ( rustBake > 0.5 ) {', IN_THIS_LIGHT)
      }
    }
    await entry.loaded
    return material
  }

  /** Compiles what draws these in the background, where the browser can. */
  async prepare(groups: THREE.Object3D[], camera: THREE.Camera) {
    if (this.isGone) return
    const known = new Set<THREE.Material>()
    const meshes: THREE.Mesh[] = []
    for (const group of groups) group.traverse((x) => {
      if (!(x instanceof THREE.Mesh) || known.has(x.material)) return
      known.add(x.material)
      meshes.push(x)
    })
    await Promise.all(meshes.map(async (mesh) => {
      await this.pace.alone(() => {
        if (this.isGone) return
        const compiled = this.renderer.compileAsync(mesh, camera, this.page).catch(() => {})
        this.compiling = Promise.all([this.compiling, compiled])
      })
    }))
    await this.compiling
  }

  /** Photographs trees, rocks and icebergs. */
  async cards(): Promise<Cards | null> {
    const kinds: { path: string; biome: number }[] = []
    // Trees of each biome, then its rocks, and icebergs at the end.
    const lists: THREE.Vector2[] = []
    const add = (paths: string[], biome: number) => {
      lists.push(new THREE.Vector2(kinds.length, paths.length))
      kinds.push(...paths.map((path) => ({ path, biome })))
    }
    for (let biome = 0; biome < 5; biome++) add(TREES[biome], biome)
    for (let biome = 0; biome < 5; biome++) add(biome === B.Arid ? ARID_ROCKS : ROCKS, biome)
    add([], 0)
    add(ICEBERGS, B.Arctic)
    const models = await Promise.all(kinds.map(({ path, biome }) => this.read(path, path.includes('/iceberg/') ? AWAY : CARD_AWAY, biome)))
    const found = models.flatMap((x, i) => (x ? [{ model: x, at: i }] : []))
    if (this.isGone || !found.length) return null
    const camera = new THREE.OrthographicCamera()
    await this.prepare(found.map((x) => x.model.group), camera)
    if (this.isGone) return null

    const target = () => {
      const made = new THREE.WebGLRenderTarget(ACROSS * CELL, Math.ceil(KINDS / ACROSS) * HEIGHTS * CELL, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: false })
      made.scissorTest = true
      this.made.push(made)
      return made
    }
    const [paint, shape] = [target(), target()]
    const looks = Array.from({ length: KINDS }, () => new THREE.Vector4())
    const { renderer, shared } = this
    const before = { color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() }
    for (const [into, mode] of [[paint, 1], [shape, 2]] as const) {
      for (const { model, at } of found) {
        const { min, max } = model.box
        const top = Math.max(0.5, max.y)
        const wide = Math.max(-min.x, max.x, -min.z, max.z) * 1.04
        const high = Math.hypot(top / 2, wide) * 1.02
        looks[at].set(wide, high, top / 2, at)
        Object.assign(camera, { left: -wide, right: wide, top: high, bottom: -high, near: 0.1, far: (wide + high) * 6 })
        camera.updateProjectionMatrix()
        for (let i = 0; i < HEIGHTS; i++) {
          await this.pace.turn()
          if (this.isGone) return null
          const up = LOWEST + i * APART
          camera.position.set(0, top / 2 + Math.sin(up) * (wide + high) * 3, Math.cos(up) * (wide + high) * 3)
          camera.lookAt(0, top / 2, 0)
          into.viewport.set((at % ACROSS) * CELL, (Math.floor(at / ACROSS) * HEIGHTS + i) * CELL, CELL, CELL)
          into.scissor.copy(into.viewport)
          // The page draws in between, so everything is put back each time.
          renderer.setClearColor(0x000000, 0)
          renderer.setRenderTarget(into)
          renderer.clear()
          shared.rustBake.value = mode
          this.scene.add(model.group)
          renderer.render(this.scene, camera)
          this.scene.clear()
          shared.rustBake.value = 0
          renderer.setRenderTarget(null)
          renderer.setClearColor(before.color, before.alpha)
        }
      }
      await this.pace.turn()
      if (this.isGone) return null
      const gl = renderer.getContext()
      renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(into.texture) as { __webglTexture: WebGLTexture }).__webglTexture)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    // What the files don't have leaves its place to another one.
    for (const { x: first, y: count } of lists) {
      const there = looks.slice(first, first + count).filter((x) => x.x > 0)
      for (let i = first; i < first + count; i++) if (!looks[i].x && there.length) looks[i].copy(there[i % there.length])
    }
    return { uniforms: { paints: { value: paint.texture }, shapes: { value: shape.texture }, looks: { value: looks }, lists: { value: lists } } }
  }

  /** The game's own ground, one picture for each kind of it. */
  async ground() {
    const look = (await this.client.procedural()).terrain
    if (!look) return null
    const { albedo } = await this.client.terrainTextures(look.textureBundle, look.albedoArrays, [], 512)
    const texture = albedo && !this.isGone ? createTexture(albedo, detectCaps(this.renderer)) : null
    if (!texture) return null
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    this.made.push(texture)
    await this.pace.alone(() => this.isGone || this.renderer.initTexture(texture))
    return texture
  }

  /** Waits for what is being compiled, which three.js can't stop. */
  async dispose() {
    this.isGone = true
    await this.compiling
    this.materials.dispose()
    for (const x of this.made) x.dispose()
  }
}

/** Everything with one material, in one piece. */
class Joined {
  private readonly at: number[] = []
  private readonly face: number[] = []
  private readonly uv: number[] = []
  private readonly uv1: number[] = []
  private readonly color: number[] = []
  private readonly index: number[] = []

  add(mesh: MeshData, { start, count }: { start: number; count: number }, matrix: number[]) {
    // The game has z the other way around.
    const place = new THREE.Matrix4().makeScale(1, 1, -1).multiply(new THREE.Matrix4().fromArray(matrix))
    const turn = new THREE.Matrix3().getNormalMatrix(place)
    const isTurned = place.determinant() < 0
    const colors = (mesh.colors8 ??= packColors(mesh))
    const known = new Map<number, number>()
    const v = new THREE.Vector3()
    const own = (i: number) => {
      let id = known.get(i)
      if (id !== undefined) return id
      id = this.at.length / 3
      known.set(i, id)
      v.fromArray(mesh.positions, i * 3).applyMatrix4(place)
      this.at.push(v.x, v.y, v.z)
      if (mesh.normals) v.fromArray(mesh.normals, i * 3).applyMatrix3(turn).normalize()
      else v.set(0, 1, 0)
      this.face.push(v.x, v.y, v.z)
      const uv = mesh.uv0
      this.uv.push(uv?.[i * 2] ?? 0, uv?.[i * 2 + 1] ?? 0)
      const other = mesh.uv1 ?? uv
      this.uv1.push(other?.[i * 2] ?? 0, other?.[i * 2 + 1] ?? 0)
      for (let k = 0; k < 4; k++) this.color.push(colors[i * 4 + k])
      return id
    }
    for (let i = start; i < start + count; i += 3) {
      const [a, b, c] = [own(mesh.indices[i]), own(mesh.indices[i + 1]), own(mesh.indices[i + 2])]
      if (isTurned) this.index.push(a, c, b)
      else this.index.push(a, b, c)
    }
  }

  done() {
    const shape = new THREE.BufferGeometry()
    for (const [name, list, size] of [['position', this.at, 3], ['normal', this.face, 3], ['uv', this.uv, 2], ['uv1', this.uv1, 2]] as const) shape.setAttribute(name, new THREE.Float32BufferAttribute(list, size))
    shape.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.color), 4, true))
    shape.setIndex(this.index)
    shape.computeBoundingBox()
    return shape
  }
}
