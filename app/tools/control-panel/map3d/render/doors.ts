import * as THREE from 'three'
import type { MapScene } from './map-scene'
import type { AssetClient } from '../../../rust-files/client'
import type { DoorData, DoorMove } from '../../../rust-files/door'
import { Rig } from '../../../rust-files/render/rig'
import type { Shapes } from './shapes'
import { SpatialSounds } from './spatial-sounds'

/** From how far a door can be opened, in metres from the eyes. */
const REACH = 3
const NAMES = /door|gate|hatch|shutter/
/** No door is further from its own middle than this. */
const LARGEST = 14
/** Nor scaled up more than this. */
const MOST_SCALE = 8
/** So one that swings doesn't slip out from under the eyes. */
const SLACK = 0.15
/** Milliseconds a door waits at most before it swings. */
const LIFT_TIME = 500

/** A placed prefab that may be a door. */
export interface PlacedDoor {
  key: number
  path: string
  /** The path of what it is drawn with, when that is another. */
  look?: () => string
  /** Where the map has it. */
  position: readonly [number, number, number]
  /** The way the game shows it, which may only be known later. */
  matrix: () => THREE.Matrix4
}

export const isDoorPath = (path: string) => NAMES.test(path.slice(path.lastIndexOf('/')))

interface Moving {
  door: PlacedDoor
  data: DoorData
  model: { group: THREE.Group; rig: Rig; release: () => void }
  isOpen: boolean
  move: DoorMove | null
  time: number
  /** How many of the move's sounds were started. */
  heard: number
  middle: THREE.Vector3
  /** Nothing of it gets farther from there. */
  radius: number
}

const placeKey = (x: number, y: number, z: number) => `${x.toFixed(1)}|${y.toFixed(1)}|${z.toFixed(1)}`

/** Opens and closes placed doors for who walks around. Only in the picture: the map stays as it is. */
export class Doors {
  private readonly near: PlacedDoor[] = []
  /** The path of what is at each place. */
  private readonly places = new Map<string, string>()
  private readonly moving = new Map<number, Moving>()
  private readonly known = new Map<string, DoorData | null>()
  private readonly asked = new Set<string>()
  private readonly loading = new Set<number>()
  private readonly sounds: SpatialSounds
  private isGone = false
  private readonly ray = new THREE.Ray()
  private readonly local = new THREE.Ray()
  private readonly inverse = new THREE.Matrix4()
  private readonly hit = new THREE.Vector3()
  /** What E would do something with. */
  aimed: { door: PlacedDoor; data: DoorData } | null = null

  constructor(
    doors: Iterable<PlacedDoor>,
    private readonly scene: MapScene,
    private readonly client: AssetClient,
    /** Takes what has these keys out of the picture, and puts all else back. Resolves once that shows. */
    private readonly lift: (keys: Iterable<number>) => Promise<unknown>,
    private readonly shapes: Shapes,
    private readonly onAim: (text: string) => void
  ) {
    this.sounds = new SpatialSounds(client)
    scene.setDoors((matrix) => {
      const path = this.places.get(placeKey(matrix[12], matrix[13], matrix[14]))
      // What turned out not to open would be in the way for good.
      return !!path && this.known.get(path) !== null
    })
    this.add(doors)
  }

  /** More of them, as a server says where they are bit by bit. */
  add(doors: Iterable<PlacedDoor>) {
    for (const door of doors) {
      if (!isDoorPath(door.path)) continue
      this.near.push(door)
      this.places.set(placeKey(...door.position), door.path)
    }
    this.scene.refreshCollision()
  }

  update(seconds: number) {
    const { camera } = this.scene
    this.sounds.listen(camera)
    this.aim()
    for (const door of this.moving.values()) {
      const { move } = door
      if (!move) continue
      door.time += seconds
      door.model.rig.pose(door.time)
      this.castShadow(door)
      while (door.heard < move.sounds.length && move.sounds[door.heard].time <= door.time) this.sounds.play(move.sounds[door.heard++].sounds, door.middle)
      if (door.time < move.clip.duration) continue
      door.move = null
      // Shut for good: the map draws it again, and it's solid.
      if (!door.isOpen) void this.settle(door)
    }
  }

  private aim() {
    const { camera } = this.scene
    // The map's space has z the other way.
    this.ray.origin.set(camera.position.x, camera.position.y, -camera.position.z)
    this.scene.sightOf(this.ray.direction).z *= -1
    let best = REACH
    let found: Doors['aimed'] = null
    for (const door of this.near) {
      const { path, position: [x, y, z] } = door
      const far = Math.hypot(x - this.ray.origin.x, y - this.ray.origin.y, z - this.ray.origin.z)
      if (far > REACH + LARGEST * MOST_SCALE) continue
      const matrix = door.matrix()
      if (far > REACH + LARGEST * matrix.getMaxScaleOnAxis()) continue
      if (!this.asked.has(path)) {
        this.asked.add(path)
        void this.shapes.of(path)
        void this.client.door(path).catch(() => null).then((data) => {
          this.known.set(path, data)
          if (!data) this.scene.refreshCollision()
          else void this.sounds.prepare([data.open, data.close].flatMap((move) => move.sounds.flatMap((x) => x.sounds)))
        })
      }
      const data = this.known.get(path)
      const shape = this.shapes.peek(path)
      if (!data || !shape) continue
      if (Math.abs(matrix.determinant()) < 1e-9) continue
      this.local.copy(this.ray).applyMatrix4(this.inverse.copy(matrix).invert())
      const box = shape.box.clone().expandByScalar(SLACK)
      const away = box.containsPoint(this.local.origin) ? 0 : (this.local.intersectBox(box, this.hit)?.applyMatrix4(matrix).distanceTo(this.ray.origin) ?? Infinity)
      if (away > best) continue
      best = away
      found = { door, data }
    }
    this.aimed = found
    this.onAim(!found ? '' : this.moving.get(found.door.key)?.isOpen ? 'Close door' : 'Open door')
  }

  /** Opens or closes the one in front. One on its way finishes first, like in the game. */
  use() {
    const { aimed } = this
    if (!aimed || this.loading.has(aimed.door.key)) return
    this.sounds.wake()
    const door = this.moving.get(aimed.door.key)
    if (!door) void this.open(aimed)
    else if (!door.move) this.start(door, false)
  }

  private async open({ door: placed, data }: NonNullable<Doors['aimed']>) {
    const { key, path } = placed
    this.loading.add(key)
    const matrix = placed.matrix()
    try {
      const model = await this.shapes.holdRig(placed.look?.() ?? path)
      if (!model) return
      if (this.isGone) return model.release()
      model.group.matrix.copy(matrix)
      this.scene.root.add(model.group)
      const sphere = (this.shapes.peek(path)?.box ?? new THREE.Box3()).getBoundingSphere(new THREE.Sphere()).applyMatrix4(matrix)
      const door: Moving = { door: placed, data, model, isOpen: false, move: null, time: 0, heard: 0, middle: sphere.center, radius: sphere.radius * 2 }
      this.moving.set(key, door)
      model.rig.use(data.open.clip, data.below)
      model.rig.pose(0)
      // Both stand in the same place until the map has taken its own away. Else a shut one would stay behind.
      await Promise.race([this.lift(this.moving.keys()), new Promise((resolve) => setTimeout(resolve, LIFT_TIME))])
      if (this.isGone) return
      this.scene.environment.redrawShadows()
      this.start(door, true)
      this.castShadow(door)
      this.scene.refreshCollision()
    } finally {
      this.loading.delete(key)
    }
  }

  private start(door: Moving, opens: boolean) {
    const { data } = door
    const move = opens ? data.open : data.close
    door.isOpen = opens
    door.move = move
    door.time = door.heard = 0
    door.model.rig.use(move.clip, data.below)
    door.model.rig.pose(0)
  }

  /** From wherever it can swing to. */
  private castShadow({ model, middle, radius }: Moving) {
    this.scene.environment.movingShadows.move(model.group, this.hit.copy(middle).setZ(-middle.z), radius)
  }

  private async settle(door: Moving) {
    const { key } = door.door
    this.moving.delete(key)
    this.loading.add(key)
    // The copy goes once the map has drawn its own, so there is no gap.
    await this.lift(this.moving.keys())
    this.scene.environment.movingShadows.remove(door.model.group)
    door.model.release()
    this.scene.props.version++
    this.scene.environment.redrawShadows()
    this.scene.refreshCollision()
    this.loading.delete(key)
  }

  dispose() {
    this.isGone = true
    this.scene.setDoors(null)
    this.onAim('')
    const all = [...this.moving.values()]
    this.moving.clear()
    if (all.length) void this.lift([]).finally(() => all.forEach(({ model }) => {
      this.scene.environment.movingShadows.remove(model.group)
      model.release()
    }))
    this.sounds.dispose()
  }
}
