import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { FigureBone, FigureData } from '../../../rust-files/figure'
import type { MeshData } from '../../../rust-files/unity/mesh'
import type { CollisionWorld } from './collision-world'
import type { MovingShadows } from './moving-shadows'
import { type Movement, PlayerMotion } from './player-motion'
import type { PropLoader } from './prop-loader'
import { toGeometry } from './shapes'
import type { WalkGround } from './walker'

/** Whose face, skin and hair it is: the game picks them by Steam ID, and this is nobody's. */
export const NOBODY = '76561197960265728'
/** Degrees the upper body leans back, out of the way of someone looking down at their own legs. */
const LEAN = 42
/** Farther than this the body stands still, and farther than that it can't be seen at all (m). */
const LIVELY = 80
const SEEN = 1500
/** Eyes above the feet of someone standing at ease, and how far below the surface the feet of someone afloat are (m). */
const EYES = 1.5
const AFLOAT = 1.46
/** The body with all its limbs is within a ball around this height above its feet (m). */
export const MIDDLE = 0.9
export const REACH = 1.6
/** Textures that take longer than this (ms) come in later. */
const TEXTURE_WAIT = 4000

const NOTHING = new THREE.MeshBasicMaterial({ visible: false })

export type PlayerState = 'none' | 'loading' | 'ready' | 'failed'

export interface Body {
  bones: THREE.Bone[]
  /** The same bones again, leaning back. */
  ownBones: THREE.Bone[]
  whole: THREE.Group
  /** What people see of themselves. */
  own: THREE.Group
  leanBack: number
  /** Its bones are where the clips put them. */
  isPosed: boolean
  release: () => void
}

/** What of the map it needs. */
interface Surroundings {
  root: THREE.Object3D
  ground: WalkGround
  collision: () => CollisionWorld | null
  shadows: () => MovingShadows
}

/**
 * The player on the map, in clothes from the game's files. On foot people see their own legs and the shadow of their
 * whole body. When they go back to looking from above the body stays where it was, to compare the size of things with.
 */
export class Player {
  onState: ((state: PlayerState) => void) | null = null
  state: PlayerState = 'none'
  private readonly group = new THREE.Group()
  private client: AssetClient | null = null
  private loader: PropLoader | null = null
  private clothing: string[] = []
  private steamId = NOBODY
  private worn = ''
  private motion: PlayerMotion | null = null
  private body: Body | null = null
  /** Goes up with every body asked for, so one that took longer can't replace a newer one. */
  private asked = 0
  private mode: 'none' | 'own' | 'left' = 'none'
  private isFlying = false
  private isKept = true
  /** What it did last, and goes on with after it was left. */
  private last: Movement | null = null
  /** How far above the land it was left, if it stands on that. */
  private above: number | null = null

  constructor(private readonly around: Surroundings) {
    this.group.name = 'Player'
    this.group.visible = false
    around.root.add(this.group)
  }

  /** The game's files were opened, for a new map. */
  setFiles(client: AssetClient, loader: PropLoader) {
    this.clear()
    this.client = client
    this.loader = loader
    if (this.mode === 'own') void this.load()
  }

  /** Short names of what they wear. */
  wear(clothing: string[]) {
    this.clothing = [...clothing]
    if (this.mode !== 'none') void this.load()
  }

  /** Whose body it is. */
  be(steamId = NOBODY) {
    this.steamId = steamId
    if (this.mode !== 'none') void this.load()
  }

  get wears(): readonly string[] {
    return this.clothing
  }

  /** Whether the body stays on the map after walking. */
  keep(isKept: boolean) {
    this.isKept = isKept
    this.show()
  }

  /** Where the body of who walks is in its two steps, if there is one that takes any. */
  get step() {
    return this.mode === 'own' && !this.isFlying && this.body ? (this.motion?.step ?? null) : null
  }

  /** And how its head goes in them. */
  get headWay() {
    return this.step === null ? null : this.motion!.headWay
  }

  /** There is a body, and it stays when walking ends. */
  get stays() {
    return this.isKept && this.body !== null
  }

  /** Where the body was left, and the way it looks. */
  get spot() {
    return this.mode === 'left' && this.stays && this.last ? this.last : null
  }

  // ---------- Walking ----------

  enter(yaw: number) {
    this.mode = 'own'
    this.isFlying = false
    this.last = null
    this.motion?.place(yaw)
    void this.load()
    this.show()
  }

  /** Walking has ended. The body stays standing there, on the ground if it was above it, or afloat over deep water. */
  leave() {
    const { last } = this
    this.mode = last ? 'left' : 'none'
    this.above = null
    if (last) {
      const { ground } = this.around
      const isInAir = this.isFlying || last.airTime > 0 || last.isJumping
      let { y, isSwimming } = last
      if (isInAir && !isSwimming && !last.isOnLadder) {
        y = this.floorUnder(last.x, y, last.z)
        const water = ground.waterAt(last.x, last.z)
        isSwimming = water - y > AFLOAT && ground.heightAt(last.x, last.z) < last.y + EYES
        if (isSwimming) y = Math.max(y, Math.min(last.y, water - AFLOAT))
      } else y -= last.bump
      // While flying nothing turned it.
      if (this.isFlying) this.motion?.place(last.yaw)
      const height = y - ground.heightAt(last.x, last.z)
      if (Math.abs(height) < 0.5 && !isSwimming && !last.isOnLadder) this.above = height
      // At ease, so it is as tall as it gets.
      this.last = { ...last, y, isSwimming, eyes: EYES, bump: 0, pitch: 0, vx: 0, vy: 0, vz: 0, isDucking: false, isJumping: false, airTime: 0 }
    }
    this.isFlying = false
    this.show()
  }

  /** Call for each frame. Without a movement nobody walks. */
  update(dt: number, move: Movement | null, isFlying: boolean, camera: THREE.Vector3) {
    if (move) {
      const isFirst = !this.last
      this.last = move
      if (isFirst) this.show()
      if (isFlying !== this.isFlying) {
        this.isFlying = isFlying
        if (!isFlying) this.motion?.place(move.yaw)
        this.show()
      }
    }
    const { motion, body, last, group } = this
    if (!motion || !body || !last || this.mode === 'none') return
    if (this.mode === 'left') {
      if (!this.isKept) return
      if (this.above !== null) last.y = this.around.ground.heightAt(last.x, last.z) + this.above
      const away = Math.hypot(camera.x - last.x, camera.y - last.y, -camera.z - last.z)
      group.visible = away < SEEN
      // Who swims never stands still, but nobody sees that from there.
      if (away > LIVELY && body.isPosed && (motion.isSettled || last.isSwimming)) return
      last.yaw = motion.yaw
    } else if (this.isFlying) return

    motion.update(dt, last, this.groundAt)
    group.position.set(motion.x, motion.y, motion.z)
    group.rotation.y = motion.yaw
    pose(body.bones, motion.rotations, motion.positions)
    body.isPosed = true
    if (this.mode === 'own') {
      body.own.position.set(...motion.leanBack(this.leaning, LEAN + body.leanBack))
      pose(body.ownBones, this.leaning, motion.positions)
    }
    this.castShadow()
  }

  private leaning = new Float32Array(0)
  private readonly middle = new THREE.Vector3()

  /** That of the whole body, though people only see their legs. */
  private castShadow() {
    const { x, y, z } = this.group.position
    this.around.shadows().move(this.body!.whole, this.middle.set(x, y + MIDDLE, -z), REACH)
  }

  private show() {
    const { group, body } = this
    group.visible = !!body && !!this.last && (this.mode === 'left' ? this.isKept : this.mode === 'own' && !this.isFlying)
    if (body) {
      body.whole.visible = this.mode === 'left'
      body.own.visible = this.mode === 'own'
      if (group.visible && body.isPosed) this.castShadow()
      else this.around.shadows().remove(body.whole)
    }
  }

  // ---------- What it stands on ----------

  /** The highest thing a foot could stand on there, for someone standing at y. */
  readonly groundAt = (x: number, y: number, z: number) => {
    const { ground, collision } = this.around
    const height = ground.heightAt(x, z)
    const world = collision()
    // In tunnels the land is overhead.
    const land = height < y + 0.6 && !world?.isInOpening(x, y, z, 0.1, 1) ? height : null
    const hit = world?.raycast(x, y + 0.5, z, 0, -1, 0, 1)
    const floor = hit ? y + 0.5 - hit.distance : null
    return land === null ? floor : floor === null ? land : Math.max(land, floor)
  }

  private floorUnder(x: number, y: number, z: number) {
    const { ground, collision } = this.around
    const height = ground.heightAt(x, z)
    const hit = collision()?.raycast(x, y + 1, z, 0, -1, 0, 300)
    const floor = hit ? y + 1 - hit.distance : -Infinity
    // From under the land it only gets to a floor down there.
    if (y < height - 1 && floor > -Infinity) return floor
    return Math.max(floor, height)
  }

  // ---------- The body ----------

  private setState(state: PlayerState) {
    if (state === this.state) return
    this.state = state
    this.onState?.(state)
  }

  private async load() {
    const { client, loader, clothing, steamId } = this
    const wanted = [steamId, ...clothing].join()
    if (!client || !loader || (this.worn === wanted && this.state !== 'none' && this.state !== 'failed')) return
    this.worn = wanted
    const current = ++this.asked
    const isStale = () => current !== this.asked || loader !== this.loader
    this.setState('loading')
    try {
      const [data, clips] = await Promise.all([client.figure({ steamId, clothing }), this.motion ? null : client.moves()])
      if (isStale()) return
      if (clips) this.motion = new PlayerMotion(data.bones, clips)
      const body = await build(data, loader)
      if (isStale()) return body.release()
      this.letGo()
      this.body = body
      this.leaning = new Float32Array(this.motion!.rotations.length)
      // Not where the last one stopped: people may have turned meanwhile.
      if (this.last && clips) this.motion!.place(this.last.yaw)
      this.group.add(body.whole, body.own)
      this.show()
      this.setState('ready')
    } catch {
      if (!isStale()) this.setState('failed')
    }
  }

  private letGo() {
    if (!this.body) return
    this.around.shadows().remove(this.body.whole)
    this.body.release()
    this.body = null
  }

  /** Lets go of everything that came from the game's files. */
  clear() {
    this.asked++
    this.letGo()
    this.motion = this.client = this.loader = null
    this.worn = ''
    if (this.mode === 'left') this.mode = 'none'
    this.show()
    this.setState('none')
  }

  dispose() {
    this.clear()
    this.group.removeFromParent()
  }
}

/** Only the first ones: clothes can bring bones of their own, which no clip moves. */
export function pose(bones: THREE.Bone[], rotations: Float32Array, positions: Float32Array) {
  const count = Math.min(bones.length, rotations.length / 4)
  for (let i = 0; i < count; i++) {
    bones[i].quaternion.fromArray(rotations, i * 4)
    bones[i].position.fromArray(positions, i * 3)
  }
}

export async function build(data: FigureData, loader: PropLoader): Promise<Body> {
  const meshKeys = [...new Set(data.parts.map((x) => x.mesh))]
  const materialKeys = new Set<string>()
  for (const { id, data: material } of data.parts.flatMap((x) => x.materials).filter((x) => x !== null)) {
    loader.knowMaterial(id, material)
    materialKeys.add(id)
  }
  const [meshes, materials] = await Promise.all([loader.holdMeshes(meshKeys), loader.holdMaterials([...materialKeys])])
  const [whole, own] = [new THREE.Group(), new THREE.Group()]
  const bones = hang(data.bones, whole)
  const ownBones = hang(data.bones, own)
  const seen = seenBones(data.bones)
  const disposable: { dispose(): void }[] = []

  for (const part of data.parts) {
    const mesh = meshes.get(part.mesh)
    if (!mesh) continue
    const drawn = mesh.submeshes.map((_, i) => materials.get(part.materials[i]?.id ?? '')?.material ?? NOTHING)
    if (drawn.every((x) => x === NOTHING)) continue
    const geometry = toGeometry(mesh)
    disposable.push(geometry)
    const { skin } = mesh
    const isSkinned = !!skin && part.bones.length * 16 >= skin.bindPoses.length
    const add = (geometry: THREE.BufferGeometry, to: THREE.Group, bones: THREE.Bone[]) => {
      let made: THREE.Mesh
      if (isSkinned) {
        const skeleton = new THREE.Skeleton(part.bones.map((x) => bones[x]), part.bones.map((_, i) => new THREE.Matrix4().fromArray(skin.bindPoses, i * 16)))
        const skinned = new THREE.SkinnedMesh(geometry, drawn)
        // Before the group has a place of its own: the bones bring that along.
        skinned.bind(skeleton, new THREE.Matrix4())
        disposable.push(skeleton)
        to.add((made = skinned))
      } else bones[part.bones[0]].add((made = new THREE.Mesh(geometry, drawn)))
      made.name = part.name
      made.frustumCulled = false
      made.receiveShadow = true
      return made
    }
    add(geometry, whole, bones).castShadow = part.castsShadow
    if (part.isUnseen) continue
    const isSeen = part.bones.map((x) => seen[x])
    if (!isSkinned) {
      if (isSeen[0]) add(geometry, own, ownBones)
      continue
    }
    const legs = seenOf(geometry, mesh, isSeen)
    if (!legs) continue
    disposable.push(legs)
    add(legs, own, ownBones)
  }

  const release = () => {
    whole.removeFromParent()
    own.removeFromParent()
    for (const x of disposable) x.dispose()
    loader.dropMeshes(meshKeys)
    loader.dropMaterials([...materialKeys])
  }
  const all: THREE.Object3D[] = []
  for (const group of [whole, own]) group.traverse((x) => (x as THREE.Mesh).isMesh && all.push(x))
  const loaded = Promise.all([...materials.values()].map((x) => x?.loaded))
  await Promise.all([loader.prepare(all), Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, TEXTURE_WAIT))])])
  return { bones, ownBones, whole, own, leanBack: data.leanBack, isPosed: false, release }
}

function hang(list: FigureBone[], group: THREE.Group) {
  const bones = list.map(({ name, position, rotation, scale }) => {
    const bone = new THREE.Bone()
    bone.name = name
    bone.position.fromArray(position)
    bone.quaternion.fromArray(rotation)
    bone.scale.fromArray(scale)
    return bone
  })
  list.forEach(({ parent }, i) => (parent < 0 ? group : bones[parent]).add(bones[i]))
  return bones
}

/** People see themselves without what is around their eyes, and without arms: with nothing to do those are only in the way. */
function seenBones(bones: FigureBone[]) {
  const out: boolean[] = []
  for (const { name, parent } of bones) out.push(name === 'pelvis' || (!/^(neck|[lr]_clavicle)$/.test(name) && !!out[parent]))
  return out
}

/** The triangles of a mesh that hang mostly on some of its bones, with the same attributes. Null if there are none. */
function seenOf(whole: THREE.BufferGeometry, { skin, indices, submeshes }: MeshData, isSeen: boolean[]) {
  const { indices: joints, weights } = skin!
  const share = (vertex: number) => {
    let sum = 0
    for (let i = vertex * 4; i < vertex * 4 + 4; i++) if (isSeen[joints[i]]) sum += weights[i]
    return sum
  }
  const shares = Float32Array.from({ length: joints.length / 4 }, (_, i) => share(i))
  const kept: number[] = []
  const geometry = new THREE.BufferGeometry()
  submeshes.forEach(({ start, count }, i) => {
    const from = kept.length
    for (let t = start; t < start + count; t += 3) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]]
      if (shares[a] + shares[b] + shares[c] > 1.5) kept.push(a, b, c)
    }
    if (kept.length > from) geometry.addGroup(from, kept.length - from, i)
  })
  if (!kept.length) return null
  for (const [name, attribute] of Object.entries(whole.attributes)) geometry.setAttribute(name, attribute)
  geometry.setIndex(kept)
  return geometry
}
