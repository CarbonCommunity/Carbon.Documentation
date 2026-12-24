import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { MovingShadows } from './moving-shadows'
import { type Body, build, MIDDLE, NOBODY, pose, REACH } from './player'
import { type Movement, PlayerMotion } from './player-motion'
import type { PropLoader } from './prop-loader'

export interface OtherPlayer {
  id: number
  name: string
  color: string
  /** The game picks face, skin and hair by it. */
  steamId?: string
  /** Short names of what they wear. */
  worn: string[]
}

/** Where someone is: on foot, or in the air where their camera is. */
export interface PlayerPlace extends Movement {
  isFlying: boolean
}

/** Someone this close would only be in the way: whoever joins looks from the same spot at first (m). */
const TOO_CLOSE = 1.2
/** Farther than this the body stands still, and farther than that it isn't drawn (m). Names always show. */
const LIVELY = 80
const SEEN = 1500
/** They come a few times a second. How fast the body gets to the newest one, and from how far away it doesn't walk there (m). */
const CATCH_UP = 10
const JUMP = 300
/** Someone who isn't heard of for this long while moving has their page in the background, and stands still (ms). */
const SILENT = 1000
/** Names tell how far away someone is from here on (m). */
const FAR = 100
/** The name is this high above the feet (m). */
const ABOVE = 2.15

interface Someone {
  player: OtherPlayer
  group: THREE.Group
  /** Stands in until there is a body, and for those without the game's files. */
  plain: THREE.Group
  tag: HTMLElement
  far: HTMLElement
  now: PlayerPlace | null
  body: Body | null
  motion: PlayerMotion | null
  worn: string
  asked: number
}

/** The others who are on the same map, each with a body and a name over it. */
export class OtherPlayers {
  private readonly all = new Map<number, Someone>()
  /** The newest of each, also of those who aren't known by name yet. */
  private readonly places = new Map<number, PlayerPlace>()
  private readonly heard = new Map<number, number>()
  private client: AssetClient | null = null
  private loader: PropLoader | null = null
  private readonly shape = new THREE.CapsuleGeometry(0.25, 1, 4, 12).translate(0, 0.76, 0)
  private readonly head = new THREE.SphereGeometry(0.17, 16, 12).translate(0, 1.62, 0)
  /** Shows which way they look. */
  private readonly eyes = new THREE.BoxGeometry(0.24, 0.07, 0.1).translate(0, 1.65, 0.13)
  private readonly dark = new THREE.MeshStandardMaterial({ color: '#15160f', roughness: 0.4 })
  private readonly at = new THREE.Vector3()
  private movedAt = 0

  constructor(
    private readonly root: THREE.Object3D,
    private readonly container: () => HTMLElement,
    private readonly shadows: () => MovingShadows
  ) {}

  /** Someone moved a moment ago. */
  get isMoving() {
    return performance.now() - this.movedAt < 500
  }

  /** Everyone there is now. */
  set(players: OtherPlayer[]) {
    const ids = new Set(players.map((x) => x.id))
    for (const [id, x] of this.all) if (!ids.has(id)) this.drop(id, x)
    for (const id of this.places.keys()) {
      if (ids.has(id)) continue
      this.places.delete(id)
      this.heard.delete(id)
    }
    for (const player of players) {
      const known = this.all.get(player.id) ?? this.add(player)
      known.player = player
      known.tag.firstChild!.textContent = player.name
      void this.load(known)
    }
  }

  move(id: number, place: PlayerPlace) {
    this.places.set(id, place)
    this.movedAt = performance.now()
    this.heard.set(id, this.movedAt)
  }

  placeOf(id: number) {
    return this.places.get(id) ?? null
  }

  private add(player: OtherPlayer) {
    const group = new THREE.Group()
    group.name = 'Other player'
    group.visible = false
    const plain = new THREE.Group()
    const material = new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.8 })
    plain.add(new THREE.Mesh(this.shape, material), new THREE.Mesh(this.head, material), new THREE.Mesh(this.eyes, this.dark))
    group.add(plain)
    this.root.add(group)
    const tag = document.createElement('div')
    tag.className = 'map-other-player'
    tag.style.setProperty('--who', player.color)
    tag.hidden = true
    const far = document.createElement('small')
    tag.append(document.createElement('span'), far)
    this.container().append(tag)
    const someone: Someone = { player, group, plain, tag, far, now: null, body: null, motion: null, worn: '', asked: 0 }
    this.all.set(player.id, someone)
    return someone
  }

  private drop(id: number, x: Someone) {
    this.letGo(x)
    x.group.removeFromParent()
    ;((x.plain.children[0] as THREE.Mesh).material as THREE.Material).dispose()
    x.tag.remove()
    this.all.delete(id)
  }

  // ---------- Bodies ----------

  /** The game's files were opened, for a new map. */
  setFiles(client: AssetClient, loader: PropLoader) {
    this.clear()
    this.client = client
    this.loader = loader
    for (const x of this.all.values()) void this.load(x)
  }

  /** Lets go of everything that came from the game's files. */
  clear() {
    this.client = this.loader = null
    for (const x of this.all.values()) this.letGo(x)
  }

  private letGo(x: Someone) {
    x.asked++
    x.worn = ''
    if (x.body) {
      this.shadows().remove(x.body.whole)
      x.body.release()
    }
    x.body = x.motion = null
    x.plain.visible = true
  }

  private async load(x: Someone) {
    const { client, loader } = this
    const { steamId = NOBODY, worn: clothing } = x.player
    const worn = [steamId, ...clothing].join()
    if (!client || !loader || x.worn === worn) return
    x.worn = worn
    const current = ++x.asked
    const isStale = () => current !== x.asked || loader !== this.loader
    try {
      const [data, clips] = await Promise.all([client.figure({ steamId, clothing }), client.moves()])
      if (isStale()) return
      const body = await build(data, loader)
      if (isStale()) return body.release()
      if (x.body) {
        this.shadows().remove(x.body.whole)
        x.body.release()
      }
      body.own.visible = false
      x.body = body
      x.motion = new PlayerMotion(data.bones, clips)
      if (x.now) x.motion.place(x.now.yaw)
      x.group.add(body.whole)
      x.plain.visible = false
      this.movedAt = performance.now()
    } catch {
      // The plain one stays.
    }
  }

  // ---------- Every frame ----------

  update(dt: number, camera: THREE.PerspectiveCamera, groundAt: (x: number, y: number, z: number) => number | null) {
    if (!this.all.size) return
    const { clientWidth: width, clientHeight: height } = this.container()
    for (const [id, x] of this.all) {
      let place = this.places.get(id)
      if (!place) continue
      if (performance.now() - this.heard.get(id)! > SILENT) place = { ...place, vx: 0, vy: 0, vz: 0 }
      this.follow(x, place, dt)
      const now = x.now!
      const away = Math.hypot(camera.position.x - now.x, camera.position.y - now.y - now.eyes, -camera.position.z - now.z)
      const isDrawn = away > TOO_CLOSE && away < SEEN
      x.group.visible = isDrawn
      if (isDrawn) this.pose(x, now, away, dt, groundAt)
      else if (x.body) this.shadows().remove(x.body.whole)
      this.at.set(now.x, now.y + ABOVE, -now.z).project(camera)
      const isInFront = this.at.x > -1 && this.at.x < 1 && this.at.y > -1 && this.at.y < 1 && away > TOO_CLOSE && this.isAhead(camera, now)
      x.tag.hidden = !isInFront
      if (!isInFront) continue
      x.tag.style.transform = `translate(${Math.round((this.at.x * 0.5 + 0.5) * width)}px, ${Math.round((0.5 - this.at.y * 0.5) * height)}px) translate(-50%, -100%)`
      const far = away < FAR ? '' : away < 1000 ? `${Math.round(away / 10) * 10} m` : `${(away / 1000).toFixed(1)} km`
      if (x.far.textContent !== far) x.far.textContent = far
    }
  }

  private readonly ahead = new THREE.Vector3()
  private isAhead(camera: THREE.Camera, { x, y, z }: PlayerPlace) {
    const { position } = camera
    return camera.getWorldDirection(this.ahead).dot({ x: x - position.x, y: y - position.y, z: -z - position.z }) > 0
  }

  private follow(x: Someone, place: PlayerPlace, dt: number) {
    const last = x.now
    if (!last || Math.hypot(last.x - place.x, last.y - place.y, last.z - place.z) > JUMP) {
      x.now = { ...place }
      x.motion?.place(place.yaw)
      return
    }
    const part = 1 - Math.exp(-dt * CATCH_UP)
    const turn = place.yaw - last.yaw
    x.now = {
      ...place,
      x: last.x + (place.x - last.x) * part,
      y: last.y + (place.y - last.y) * part,
      z: last.z + (place.z - last.z) * part,
      yaw: last.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * part,
      pitch: last.pitch + (place.pitch - last.pitch) * part,
    }
  }

  private pose(x: Someone, now: PlayerPlace, away: number, dt: number, groundAt: (x: number, y: number, z: number) => number | null) {
    const { body, motion, group } = x
    if (!body || !motion) {
      group.position.set(now.x, now.y, now.z)
      group.rotation.y = now.yaw
      return
    }
    if (away < LIVELY || !body.isPosed) {
      motion.update(dt, now, now.isFlying ? null : groundAt)
      pose(body.bones, motion.rotations, motion.positions)
      body.isPosed = true
      group.position.set(motion.x, motion.y, motion.z)
      group.rotation.y = motion.yaw
    } else {
      group.position.set(now.x, now.y, now.z)
      group.rotation.y = now.yaw
    }
    const { x: atX, y, z } = group.position
    this.shadows().move(body.whole, this.at.set(atX, y + MIDDLE, -z), REACH)
  }

  dispose() {
    this.set([])
    this.clear()
    for (const x of [this.shape, this.head, this.eyes, this.dark]) x.dispose()
  }
}
