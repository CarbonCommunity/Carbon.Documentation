import type { FigureBone } from '../../../rust-files/figure'
import type { ClipData } from '../../../rust-files/unity/clip'
import { HEAD_WAVES } from './head-motion'

/** What someone on foot is doing, in Unity space: metres, seconds and radians. */
export interface Movement {
  /** Where the feet are, and how high the eyes are above them. */
  x: number
  y: number
  z: number
  eyes: number
  /** How much of y is only the eyes still catching up with a step up or down. */
  bump: number
  /** Where they look: facing +Z at 0, up is positive. */
  yaw: number
  pitch: number
  vx: number
  vy: number
  vz: number
  isDucking: boolean
  isJumping: boolean
  /** Seconds without anything under the feet. */
  airTime: number
  isOnLadder: boolean
  isSwimming: boolean
}

/** A clip somewhere in a plane of speeds. `slow` is how many times longer it takes there. */
interface Spot {
  clip: ClipData
  at: [forward: number, right: number]
  slow: number
}

interface Turn {
  clip: ClipData
  /** Radians, to the right. */
  angle: number
  /** How far the pelvis has turned at each sample. */
  yaw: Float32Array
}

type State = 'stand' | 'crouch' | 'swim' | 'climb' | 'jump' | 'fall' | 'turn'

/** Something the body does. A new one fades in over those before it. */
interface Layer {
  state: State
  weight: number
  /** Seconds until it has taken over. */
  fade: number
  /** From 0 to 1 through its clips. */
  phase: number
  /** Which clips, and how much of each. */
  parts: { clip: ClipData; weight: number; slow: number; turn?: Turn }[]
  isCrouched: boolean
}

const DEGREES = Math.PI / 180
/** The game's own: slower than this (m/s) the feet stay where they are, and the body turns over them. */
const TURN_MOVE = 0.5
const TURN_FADE = 0.12
/** Looking this far to the side makes the feet follow. */
const TURN_FROM = 45 * DEGREES
/** So does less, after a while. */
const TURN_LEAST = 15 * DEGREES
const TURN_WAIT = 0.6
/** A spine only turns this far. Past that the feet slide along. */
const TWIST_MOST = 100 * DEGREES
/** By this part of a turn the body is there, and can go on with the next. */
const TURN_DONE = 0.6
const JUMP_END = 0.74
/** Off the ground for less than this is a step down, not a fall. */
const FALL_AFTER = 0.16
/** How far the feet reach up and down to stand on what is there. */
const REACH = 0.35
/** Looking down, these are this far behind the eyes (m). */
const NECK_BEHIND = 0.46
const HIPS_BEHIND = 0.2
const FADES: Record<State, number> = { stand: 0.18, crouch: 0.2, swim: 0.25, climb: 0.3, jump: 0.05, fall: 0.248, turn: TURN_FADE }

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const towards = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const wrap = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2))

type Quat = [number, number, number, number]
type Vec = [number, number, number]

const multiply = ([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
const inverse = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w]
const about = ([x, y, z]: Vec, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return [x * s, y * s, z * s, Math.cos(angle / 2)]
}
const cross = ([ax, ay, az]: Vec, [bx, by, bz]: Vec): Vec => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const length = (a: Vec) => Math.hypot(...a)
const unit = (a: Vec): Vec => {
  const l = length(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const rotate = ([x, y, z, w]: Quat, v: Vec): Vec => {
  const t = cross([x, y, z], v).map((n) => n * 2) as Vec
  const u = cross([x, y, z], t)
  return [v[0] + w * t[0] + u[0], v[1] + w * t[1] + u[1], v[2] + w * t[2] + u[2]]
}
const between = (a: Vec, b: Vec) => Math.acos(clamp(dot(unit(a), unit(b)), -1, 1))

const UP: Vec = [0, 1, 0]
const RIGHT: Vec = [1, 0, 0]

/**
 * How the body of someone on foot moves, put together from the game's clips the way its own animator does it: the way
 * and speed they go pick the steps, standing still the upper body follows the view, and the feet step around once it has
 * turned too far. Feet stand on what is under them. Knows nothing of drawing: it fills in where each bone is.
 */
export class PlayerMotion {
  /** Of every bone below its parent, xyzw and xyz. */
  readonly rotations: Float32Array
  readonly positions: Float32Array
  /** Where the body stands, and the way its feet point. */
  x = 0
  y = 0
  z = 0
  yaw = 0
  /** Something besides breathing goes on. */
  isMoving = true
  private readonly parents: Int16Array
  private readonly bone: Record<'pelvis' | 'spine1' | 'spine2' | 'spine3' | 'spine4' | 'neck' | 'head', number>
  private readonly legs: { hip: number; knee: number; foot: number; lift: number }[]
  private layers: Layer[] = []
  private readonly spots: Record<'stand' | 'crouch' | 'swim' | 'climb' | 'jump', Spot[]>
  private readonly turns: { stand: Turn[]; crouch: Turn[] }
  private readonly fall: ClipData
  /** Of the body, forward and to the right. */
  private forward = 0
  private right = 0
  private pitch = 0
  /** How far the view is turned from the feet. */
  private twist = 0
  private lowered = 0
  private waited = 0
  private isPlaced = false
  /** When the left foot comes down in clips that take steps, from 0 to 1. */
  private readonly starts = new Map<ClipData, number>()
  /** How the head goes in them, from there on. */
  private readonly headWays = new Map<ClipData, Float32Array>()

  constructor(
    bones: FigureBone[],
    clips: Record<string, ClipData>
  ) {
    this.parents = Int16Array.from(bones, (x) => x.parent)
    this.rotations = Float32Array.from(bones.flatMap((x) => x.rotation))
    this.positions = Float32Array.from(bones.flatMap((x) => x.position))
    const index = (name: string) => bones.findIndex((x) => x.name === name)
    this.bone = { pelvis: index('pelvis'), spine1: index('spine1'), spine2: index('spine2'), spine3: index('spine3'), spine4: index('spine4'), neck: index('neck'), head: index('head') }
    this.legs = ['l', 'r'].map((side) => ({ hip: index(`${side}_hip`), knee: index(`${side}_knee`), foot: index(`${side}_foot`), lift: 0 }))

    const spot = (clip: string, forward: number, right: number, slow = 1): Spot => ({ clip: clips[clip], at: [forward, right], slow })
    const around = (clip: string, far: number, near: number, slow = 1) =>
      ([['N', far, 0], ['NE', near, near], ['E', 0, far], ['SE', -near, near], ['S', -far, 0], ['SW', -near, -near], ['W', 0, -far], ['NW', near, -near]] as const).map(([side, forward, right]) => spot(`${clip}_${side}`, forward, right, slow))
    this.spots = {
      stand: [spot('3p_idle_unarmed', 0, 0), ...around('3p_jog', 2.7, 1.9), ...around('3p_jog', 1.7, 1.2, 1.33), spot('3p_sprint', 5, 0), spot('3p_jog_N', 3.84, 0.03, 0.83)],
      // The game has these by the part of the full speed.
      crouch: [spot('3p_crouch_idle', 0, 0), ...around('3p_crouch', 1.7, 1.2)],
      swim: [
        spot('3p_swim_treadWater', 0, 0),
        spot('3p_swim_treadWater_S', -0.75, 0),
        spot('3p_swim_treadWater_N', 0.75, 0),
        spot('3p_swim_treadWater_W', 0, -0.5),
        spot('3p_swim_treadWater_E', 0, 0.5),
        spot('3p_swim_N', 1.4, 0),
        spot('3p_swim_treadWater_SW', -0.45, -0.35),
        spot('3p_swim_treadWater_SE', -0.45, 0.35),
        spot('3p_swim_treadWater_NW', 0.45, -0.35),
        spot('3p_swim_treadWater_NE', 0.45, 0.35),
      ],
      climb: [spot('3p_climb_idle', 0, 0), spot('3p_climb_up', 1, 0), spot('3p_climb_down', -1, 0), spot('3p_climb_left', 0, -1), spot('3p_climb_right', 0, 1)],
      jump: [spot('3p_jump', 0, 0), spot('3p_jump_N', 1, 0), spot('3p_jump_S', -1, 0), spot('3p_jump_W', 0, -1), spot('3p_jump_E', 0, 1)],
    }
    this.fall = clips['3p_jump_midair']
    const { pelvis } = this.bone
    const turns = (stance: string, angles: [name: number, angle: number][]) =>
      (['left', 'right'] as const).flatMap((side) => angles.map(([name, angle]): Turn => ({ clip: clips[`3p_${stance}_turn_${side}_${name}`], angle: (side === 'left' ? -angle : angle) * DEGREES, yaw: new Float32Array(0) }))).map((x) => ({ ...x, yaw: x.clip ? yawOf(x.clip, pelvis) : x.yaw })).sort((a, b) => a.angle - b.angle)
    this.turns = {
      stand: turns('idle', [[15, 15], [45, 45], [90, 90], [135, 135], [180, 180]]),
      // What they call 45 turns by 30.
      crouch: turns('crouch', [[15, 15], [45, 30], [90, 90]]),
    }
    const used = [...Object.values(this.spots).flat(), ...this.turns.stand, ...this.turns.crouch, { clip: this.fall }]
    if (used.some((x) => !x.clip) || Object.values(this.bone).some((x) => x < 0) || this.legs.some((x) => x.hip < 0 || x.knee < 0 || x.foot < 0)) {
      throw new Error('These files don’t have what a player needs to move.')
    }
    for (const { clip, at: [forward, right] } of [this.spots.stand, this.spots.crouch, this.spots.climb].flat()) if ((forward || right) && !this.starts.has(clip)) {
      this.starts.set(clip, this.startOf(clip))
      this.headWays.set(clip, this.headWayOf(clip, this.starts.get(clip)!))
    }
  }

  /** Starts over at another place, facing a way. */
  place(yaw: number) {
    this.yaw = yaw
    this.layers = []
    this.isPlaced = false
    this.forward = this.right = this.pitch = this.lowered = this.waited = 0
    for (const leg of this.legs) leg.lift = 0
  }

  /** It stands there, and nothing fades anymore. */
  get isSettled() {
    return this.isPlaced && !this.isMoving
  }

  /** `groundAt` is how high the ground is under a point, or null for the last known. */
  update(dt: number, move: Movement, groundAt: ((x: number, y: number, z: number) => number | null) | null) {
    this.x = move.x
    this.y = move.y
    this.z = move.z
    const speed = Math.hypot(move.vx, move.vz)
    const isStill = speed < TURN_MOVE
    this.follow(dt, move, isStill)

    // As the body sees it, not the eyes: its feet are what goes.
    const sin = Math.sin(this.yaw)
    const cos = Math.cos(this.yaw)
    const k = this.isPlaced ? towards(move.isSwimming ? 5 : 14, dt) : 1
    this.forward += (move.vx * sin + move.vz * cos - this.forward) * k
    this.right += (move.vx * cos - move.vz * sin - this.right) * k
    this.pitch += (move.pitch - this.pitch) * (this.isPlaced ? towards(16, dt) : 1)
    this.isPlaced = true

    this.choose(dt, move, isStill)
    this.advance(dt, move)
    this.pose()
    this.swim(move)
    this.stand(dt, move, groundAt)
    this.look(move)
    const top = this.layers[this.layers.length - 1]
    const isResting = top.state === 'stand' || top.state === 'crouch' || (top.state === 'climb' && Math.abs(move.vy) < 0.05)
    this.isMoving = !isStill || this.layers.length > 1 || !isResting || Math.abs(wrap(move.yaw - this.yaw)) > 0.5 * DEGREES || Math.abs(move.pitch - this.pitch) > 0.01
  }

  /** Where it is in its two steps: 0 when the left foot comes down, a half when the right one does. Null when it takes none. */
  get step(): number | null {
    const { top } = this
    if (!top || (top.state !== 'stand' && top.state !== 'crouch' && top.state !== 'climb')) return null
    let [x, y] = [0, 0]
    for (const { clip, weight } of top.parts) {
      const start = this.starts.get(clip)
      if (start === undefined) continue
      x += Math.cos(start * Math.PI * 2) * weight
      y += Math.sin(start * Math.PI * 2) * weight
    }
    if (Math.hypot(x, y) < 0.05) return null
    const step = top.phase - Math.atan2(y, x) / (Math.PI * 2)
    return step - Math.floor(step)
  }

  /** How the head goes in the steps it takes now, for HeadMotion. Null when it takes none. */
  get headWay(): Float32Array | null {
    const { top } = this
    if (!top || this.step === null) return null
    const out = new Float32Array(HEAD_WAVES * 4)
    let sum = 0
    for (const { clip, weight } of top.parts) {
      const way = this.headWays.get(clip)
      if (!way) continue
      sum += weight
      for (let i = 0; i < out.length; i++) out[i] += way[i] * weight
    }
    return sum < 0.05 ? null : out.map((x) => x / sum)
  }

  /** The waves the head goes up and down and to the sides in, made as large as one is high. */
  private headWayOf(clip: ClipData, start: number): Float32Array {
    const own = [this.rotations, this.positions].map((x) => x.slice())
    const last = clip.samples - 1
    const out = new Float32Array(HEAD_WAVES * 4)
    for (let i = 0; i < last; i++) {
      for (const { path, kind, values } of clip.tracks) {
        if (kind === 'rotation') this.rotations.set(values.subarray(i * 4, i * 4 + 4), path * 4)
        else if (kind === 'position') this.positions.set(values.subarray(i * 3, i * 3 + 3), path * 3)
      }
      const [x, y] = this.find(this.bone.head).at
      for (let wave = 1; wave <= HEAD_WAVES; wave++) {
        const angle = (i / last - start) * wave * Math.PI * 2
        const to = (wave - 1) * 2
        out[to] += (y * Math.cos(angle) * 2) / last
        out[to + 1] += (y * Math.sin(angle) * 2) / last
        out[HEAD_WAVES * 2 + to] += (x * Math.cos(angle) * 2) / last
        out[HEAD_WAVES * 2 + to + 1] += (x * Math.sin(angle) * 2) / last
      }
    }
    this.rotations.set(own[0])
    this.positions.set(own[1])
    let high = 0
    for (let i = 0; i < 48; i++) {
      let up = 0
      for (let wave = 1; wave <= HEAD_WAVES; wave++) up += out[wave * 2 - 2] * Math.cos((i / 48) * wave * Math.PI * 2) + out[wave * 2 - 1] * Math.sin((i / 48) * wave * Math.PI * 2)
      high = Math.max(high, Math.abs(up))
    }
    return high > 0.001 ? out.map((x) => x / high) : out.fill(0)
  }

  /** A quarter of the way after the left foot was at its highest next to the right one. */
  private startOf(clip: ClipData) {
    const turns = new Map(clip.tracks.filter((x) => x.kind === 'rotation').map((x) => [x.path, x.values]))
    const heightOf = (foot: number, sample: number) => {
      let at: Vec = [0, 0, 0]
      for (let i = foot; i >= 0 && i !== this.bone.pelvis; i = this.parents[i]) {
        const values = turns.get(i)
        const [x, y, z] = rotate(values ? quatAt(values, sample) : quatAt(this.rotations, i), at)
        at = [x + this.positions[i * 3], y + this.positions[i * 3 + 1], z + this.positions[i * 3 + 2]]
      }
      const values = turns.get(this.bone.pelvis)
      return rotate(values ? quatAt(values, sample) : quatAt(this.rotations, this.bone.pelvis), at)[1]
    }
    let [x, y] = [0, 0]
    const last = clip.samples - 1
    for (let i = 0; i < last; i++) {
      const lift = heightOf(this.legs[0].foot, i) - heightOf(this.legs[1].foot, i)
      x += lift * Math.cos((i / last) * Math.PI * 2)
      y += lift * Math.sin((i / last) * Math.PI * 2)
    }
    return Math.atan2(y, x) / (Math.PI * 2) + 0.25
  }

  // ---------- What it does ----------

  private get top(): Layer | undefined {
    return this.layers[this.layers.length - 1]
  }

  /** On the move the body faces where they look. Standing, it only comes along when it has to. */
  private follow(dt: number, move: Movement, isStill: boolean) {
    const off = wrap(move.yaw - this.yaw)
    const isFree = !isStill && !move.isOnLadder
    if (isFree || move.isSwimming || move.airTime > FALL_AFTER) this.yaw += off * towards(12, dt)
    const most = move.isOnLadder ? 60 * DEGREES : TWIST_MOST
    const left = wrap(move.yaw - this.yaw)
    if (Math.abs(left) > most) this.yaw += left - Math.sign(left) * most
    this.yaw = wrap(this.yaw)
  }

  private start(state: State, parts: Layer['parts'], phase = 0, isCrouched = false) {
    const { top } = this
    this.layers.push({ state, weight: top ? 0 : 1, fade: top?.state === 'fall' || top?.state === 'jump' || top?.state === 'climb' ? 0.1 : FADES[state], phase, parts, isCrouched })
  }

  private choose(dt: number, move: Movement, isStill: boolean) {
    const { top } = this
    const isUp = top?.state === 'jump' || top?.state === 'fall'
    if (move.isSwimming) return this.go('swim')
    if (move.isOnLadder) return this.go('climb')
    if (move.isJumping && !isUp) {
      // Which way it goes is settled when it begins.
      const speed = Math.max(1, Math.hypot(this.forward, this.right))
      return this.start('jump', blend(this.spots.jump, this.forward / speed, this.right / speed))
    }
    const isOff = move.isJumping || move.airTime > (isUp ? 0 : FALL_AFTER)
    if (isOff) return top?.state === 'jump' && top.phase < JUMP_END ? undefined : this.go('fall')

    const stance = move.isDucking ? 'crouch' : 'stand'
    if (!isStill) return this.go(stance)
    const off = wrap(move.yaw - this.yaw)
    const isTurning = top?.state === 'turn' && top.isCrouched === move.isDucking && top.phase < 1
    // What is left once the turn that is under way is over.
    const left = isTurning ? wrap(off - turnOf(top!, 1) + turnOf(top!, top!.phase)) : off
    this.waited = Math.abs(left) > TURN_LEAST && !isTurning ? this.waited + dt : 0
    if (isTurning && (top!.phase < TURN_DONE || Math.abs(left) < TURN_FROM)) return
    if (Math.abs(left) >= TURN_FROM || this.waited > TURN_WAIT) {
      this.waited = 0
      return this.turn(off, move.isDucking)
    }
    this.go(stance)
  }

  private go(state: Exclude<State, 'turn'>) {
    const { top } = this
    if (top?.state === state) return
    // Steps go on where they were when someone ducks.
    const isOnFoot = (x?: State) => x === 'stand' || x === 'crouch'
    this.start(state, state === 'fall' ? [{ clip: this.fall, weight: 1, slow: 1 }] : [], isOnFoot(state) && isOnFoot(top?.state) ? top!.phase : 0, state === 'crouch')
  }

  private turn(off: number, isCrouched: boolean) {
    const all = isCrouched ? this.turns.crouch : this.turns.stand
    const angle = clamp(off, all[0].angle, all[all.length - 1].angle)
    let next = all.findIndex((x) => x.angle >= angle - 1e-6)
    const sides = all.filter((x) => Math.sign(x.angle) === Math.sign(angle))
    // Never half of one to the left and half of one to the right.
    if (Math.abs(angle) <= TURN_LEAST) next = all.indexOf(sides.reduce((a, b) => (Math.abs(a.angle) < Math.abs(b.angle) ? a : b)))
    const [b, a] = [all[next], all[next - 1]]
    const part = a && Math.sign(a.angle) === Math.sign(b.angle) ? clamp((angle - a.angle) / (b.angle - a.angle), 0, 1) : 1
    const parts = [{ clip: b.clip, weight: part, slow: 1, turn: b }]
    if (part < 1) parts.push({ clip: a.clip, weight: 1 - part, slow: 1, turn: a })
    this.start('turn', parts, 0, isCrouched)
  }

  private advance(dt: number, move: Movement) {
    const top = this.top!
    if (top.state === 'stand' || top.state === 'crouch') top.parts = blend(this.spots[top.state], this.forward, this.right)
    else if (top.state === 'swim') {
      // Up and down is part of the way ahead when looking there.
      const forward = this.forward * Math.cos(move.pitch) + move.vy * Math.sin(move.pitch)
      top.parts = blend(this.spots.swim, forward, this.right)
    } else if (top.state === 'climb') top.parts = blend(this.spots.climb, clamp(move.vy / 0.85, -1, 1), clamp(this.right / 0.85, -1, 1))

    for (const layer of this.layers) {
      const duration = layer.parts.reduce((sum, x) => sum + x.weight * x.clip.duration * x.slow, 0)
      let rate = 1
      if (layer.state === 'turn') {
        const off = Math.abs(wrap(move.yaw - this.yaw)) / DEGREES
        rate = off <= 90 ? 1 + 0.35 * clamp((off - 45) / 45, 0, 1) : 1.35 + 0.25 * clamp((off - 90) / 90, 0, 1)
      } else if (layer === top && (layer.state === 'stand' || layer.state === 'crouch')) {
        // Someone faster than the fastest steps takes them faster.
        rate = Math.max(1, Math.hypot(this.forward, this.right) / (layer.state === 'stand' ? 5 : 1.7))
      } else if (layer.state === 'climb' && move.vy > 0.85) rate = move.vy / 0.85
      const before = layer.phase
      layer.phase += (dt * rate) / Math.max(0.05, duration)
      if (layer.state === 'jump' || layer.state === 'turn') layer.phase = Math.min(1, layer.phase)
      else layer.phase %= 1
      // The clip turns the pelvis and steps the feet around it. The body takes the turn over, so its feet stay put.
      if (layer.state === 'turn' && layer === top) this.yaw = wrap(this.yaw + turnOf(layer, layer.phase) - turnOf(layer, before))
      if (layer !== this.layers[0]) layer.weight = Math.min(1, layer.weight + dt / layer.fade)
    }
    const last = this.layers.findLastIndex((x) => x.weight >= 1)
    if (last > 0) this.layers.splice(0, last)
  }

  /** How much of what is seen is one of these. */
  private share(...states: State[]) {
    let left = 1
    let sum = 0
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const { state, weight } = this.layers[i]
      const part = i === 0 ? left : left * weight
      if (states.includes(state)) sum += part
      left -= part
    }
    return sum
  }

  // ---------- Where that puts the bones ----------

  private pose() {
    const { rotations, positions } = this
    const { pelvis } = this.bone
    const samples: { clip: ClipData; weight: number; phase: number; back: number }[] = []
    let left = 1
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const { weight, parts, phase } = this.layers[i]
      const part = i === 0 ? left : left * weight
      left -= part
      for (const x of parts) if (x.weight * part > 0.001) samples.push({ clip: x.clip, weight: x.weight * part, phase, back: x.turn ? -sampleYaw(x.turn, phase) : 0 })
    }
    const total = samples.reduce((sum, x) => sum + x.weight, 0)
    const isSet = new Set<number>()
    for (const { clip, weight, phase, back } of samples) {
      const at = phase * (clip.samples - 1)
      const first = Math.min(Math.floor(at), clip.samples - 2)
      const next = at - first
      const w = weight / total
      for (const { path, kind, values } of clip.tracks) {
        if (kind === 'scale') continue
        const isRotation = kind === 'rotation'
        const size = isRotation ? 4 : 3
        const out = isRotation ? rotations : positions
        const to = path * size
        const id = path * 2 + (isRotation ? 1 : 0)
        const from = first * size
        const isFirst = !isSet.has(id)
        if (isFirst) {
          isSet.add(id)
          out.fill(0, to, to + size)
        }
        let value: number[] = []
        // A rotation and its opposite are the same, but only those on one side can be added up.
        let side = 1
        if (isRotation) for (let i = 0, d = 0; i < 4; i++) side = (d += values[from + i] * values[from + 4 + i]) < 0 ? -1 : 1
        for (let i = 0; i < size; i++) value.push(values[from + i] * (1 - next) + values[from + size + i] * next * side)
        if (path === pelvis && back) value = isRotation ? multiply(about(UP, back), value as Quat) : rotate(about(UP, back), value as Vec)
        side = isRotation && !isFirst && value.reduce((sum, v, i) => sum + v * out[to + i], 0) < 0 ? -1 : 1
        for (let i = 0; i < size; i++) out[to + i] += value[i] * w * side
      }
    }
    for (let i = 0; i < rotations.length; i += 4) {
      const l = Math.hypot(rotations[i], rotations[i + 1], rotations[i + 2], rotations[i + 3]) || 1
      for (let j = i; j < i + 4; j++) rotations[j] /= l
    }
  }

  /** The clips lie in the water at their own height. The head belongs where the eyes are. */
  private swim({ eyes, pitch }: Movement) {
    const share = this.share('swim')
    if (share < 0.001) return
    const neck = this.find(this.bone.neck).at
    const to = this.bone.pelvis * 3
    this.positions[to + 1] += (eyes - 0.1 - neck[1]) * share
    // Behind the eyes, wherever they look.
    this.positions[to] -= neck[0] * share
    this.positions[to + 2] += (-0.12 * Math.cos(pitch) - neck[2]) * share
  }

  /** Puts the feet on stairs, slopes and stones instead of into or above them. */
  private stand(dt: number, move: Movement, groundAt: ((x: number, y: number, z: number) => number | null) | null) {
    const isOnGround = this.share('stand', 'crouch', 'turn') > 0.5 && move.airTime < FALL_AFTER
    const sin = Math.sin(this.yaw)
    const cos = Math.cos(this.yaw)
    const k = towards(18, dt)
    const feet = this.legs.map(({ foot }) => this.find(foot))
    this.legs.forEach((leg, i) => {
      const [x, , z] = feet[i].at
      const height = isOnGround && groundAt ? groundAt(this.x + x * cos + z * sin, this.y, this.z - x * sin + z * cos) : null
      const wanted = !isOnGround ? 0 : height === null ? (groundAt ? 0 : leg.lift) : height - this.y
      // Further down there is no ground for this foot.
      leg.lift += ((wanted < -REACH ? 0 : Math.min(wanted, REACH)) - leg.lift) * k
    })
    this.lowered += (Math.min(0, ...this.legs.map((x) => x.lift)) - this.lowered) * k
    if (Math.abs(this.lowered) < 1e-4 && this.legs.every((x) => Math.abs(x.lift) < 1e-4)) return
    this.positions[this.bone.pelvis * 3 + 1] += this.lowered
    this.legs.forEach((leg, i) => {
      const [x, y, z] = feet[i].at
      this.reach(leg, [x, y + leg.lift, z], feet[i].turn)
    })
  }

  /** Bends a leg so its foot is somewhere, turned as it was. */
  private reach({ hip, knee, foot }: { hip: number; knee: number; foot: number }, to: Vec, footTurn: Quat) {
    const a = this.find(hip)
    const b = this.find(knee)
    const c = this.find(foot)
    const thigh = length(minus(b.at, a.at))
    const shin = length(minus(c.at, b.at))
    const far = clamp(length(minus(to, a.at)), Math.abs(thigh - shin) + 0.01, thigh + shin - 0.002)
    const now = minus(c.at, a.at)
    let axis = cross(now, minus(b.at, a.at))
    if (length(axis) < 1e-5) axis = [-1, 0, 0]
    axis = unit(axis)
    const atHip = Math.acos(clamp((thigh * thigh + far * far - shin * shin) / (2 * thigh * far), -1, 1))
    const atKnee = Math.acos(clamp((thigh * thigh + shin * shin - far * far) / (2 * thigh * shin), -1, 1))
    const bend = about(axis, atHip - between(now, minus(b.at, a.at)))
    const fold = about(axis, atKnee - between(minus(a.at, b.at), minus(c.at, b.at)))
    const swing = turnTo(now, minus(to, a.at))
    const hipTurn = multiply(swing, multiply(bend, a.turn))
    const kneeTurn = multiply(swing, multiply(bend, multiply(fold, b.turn)))
    this.set(hip, multiply(inverse(this.find(this.parents[hip]).turn), hipTurn))
    this.set(knee, multiply(inverse(hipTurn), kneeTurn))
    this.set(foot, multiply(inverse(kneeTurn), footTurn))
  }

  /** Turns the upper body and the head where they look. */
  private look({ yaw }: Movement) {
    const off = (this.twist = clamp(wrap(yaw - this.yaw), -TWIST_MOST, TWIST_MOST))
    const { spine1, spine2, spine3, spine4, neck, head } = this.bone
    for (const [bone, part] of [[spine1, 0.08], [spine2, 0.12], [spine3, 0.15], [spine4, 0.15], [neck, 0.2], [head, 0.3]] as const) this.turnBone(bone, about(UP, off * part))
    // Lying in the water the head is up already.
    const amount = this.pitch * (1 - this.share('swim'))
    const side = rotate(about(UP, off), RIGHT)
    for (const [bone, part] of [[spine4, 0.15], [neck, 0.3], [head, 0.35]] as const) this.turnBone(bone, about(side, -amount * part))
  }

  /**
   * Bends the upper body back, out of the way of someone looking down at their own legs. Of another set of rotations.
   * Gives how far back all of it has to go as well, next to the feet: steps lean forward, more so when running.
   */
  leanBack(rotations: Float32Array, degrees: number): Vec {
    rotations.set(this.rotations)
    const { pelvis, spine1, spine2, spine4 } = this.bone
    const back = minus(this.find(spine4).at, this.find(pelvis).at)
    // Someone lying on the water has their back behind the eyes already.
    const upright = clamp((unit(back)[1] - 0.35) / 0.4, 0, 1)
    const angle = degrees * DEGREES * upright
    // Away from where they look, not from where the feet point.
    const side = rotate(about(UP, this.twist), RIGHT)
    for (const [bone, part] of [[spine1, 0.65], [spine2, 0.35]] as const) {
      const parent = this.find(this.parents[bone], rotations).turn
      const local = multiply(inverse(parent), multiply(about(side, -angle * part), multiply(parent, quatAt(rotations, bone))))
      rotations.set(local, bone * 4)
    }
    const ahead = rotate(about(UP, this.twist), [0, 0, 1])
    const far = upright * clamp(Math.max(dot(this.find(this.bone.neck, rotations).at, ahead) + NECK_BEHIND, dot(this.find(pelvis).at, ahead) + HIPS_BEHIND), 0, 0.5)
    return [-ahead[0] * far, 0, -ahead[2] * far]
  }

  private turnBone(bone: number, by: Quat) {
    const parent = this.find(this.parents[bone]).turn
    this.set(bone, multiply(inverse(parent), multiply(by, multiply(parent, quatAt(this.rotations, bone)))))
  }

  private set(bone: number, turn: Quat) {
    this.rotations.set(turn, bone * 4)
  }

  /** Where a bone is and how it's turned, next to the feet. */
  find(bone: number, rotations = this.rotations): { at: Vec; turn: Quat } {
    let at: Vec = [0, 0, 0]
    let turn: Quat = [0, 0, 0, 1]
    for (let i = bone; i >= 0; i = this.parents[i]) {
      const own = quatAt(rotations, i)
      const [x, y, z] = rotate(own, at)
      at = [x + this.positions[i * 3], y + this.positions[i * 3 + 1], z + this.positions[i * 3 + 2]]
      turn = multiply(own, turn)
    }
    return { at, turn }
  }
}

const quatAt = (from: Float32Array, bone: number): Quat => [from[bone * 4], from[bone * 4 + 1], from[bone * 4 + 2], from[bone * 4 + 3]]

/** The shortest turn from one way to another. */
function turnTo(from: Vec, to: Vec): Quat {
  const axis = cross(unit(from), unit(to))
  const l = length(axis)
  return l < 1e-7 ? [0, 0, 0, 1] : about([axis[0] / l, axis[1] / l, axis[2] / l], between(from, to))
}

/** How far the pelvis has turned from the start of a clip, at each of its samples. */
function yawOf(clip: ClipData, pelvis: number) {
  const out = new Float32Array(clip.samples)
  const values = clip.tracks.find((x) => x.path === pelvis && x.kind === 'rotation')?.values
  if (!values) return out
  const start = inverse(quatAt(values, 0))
  for (let i = 1; i < clip.samples; i++) {
    const [, y, , w] = multiply(quatAt(values, i), start)
    out[i] = out[i - 1] + wrap(2 * Math.atan2(y, w) - out[i - 1])
  }
  return out
}

function sampleYaw({ yaw }: Turn, phase: number) {
  const at = phase * (yaw.length - 1)
  const first = Math.min(Math.floor(at), yaw.length - 2)
  return yaw[first] + (yaw[first + 1] - yaw[first]) * (at - first)
}

const turnOf = ({ parts }: Layer, phase: number) => parts.reduce((sum, x) => sum + x.weight * (x.turn ? sampleYaw(x.turn, phase) : 0), 0)

/**
 * How much of each clip makes up a speed: Unity's "freeform directional", which looks at how fast and which way a speed
 * goes rather than at how far it is from the others.
 */
function blend(spots: Spot[], forward: number, right: number): Layer['parts'] {
  const speed = Math.hypot(forward, right)
  const angle = ([f, r]: readonly [number, number]) => Math.atan2(r, f)
  const isAt = (l: number) => l > 1e-3
  const weights = spots.map(({ at }, i) => {
    const own = Math.hypot(...at)
    let least = 1
    spots.forEach(({ at: other }, j) => {
      if (i === j) return
      const far = Math.hypot(...other)
      const middle = (own + far) / 2
      const ex = (far - own) / middle
      const ey = isAt(own) && isAt(far) ? wrap(angle(other) - angle(at)) * 2 : 0
      const px = (speed - own) / middle
      const py = isAt(own) && isAt(speed) ? wrap(angle([forward, right]) - angle(at)) * 2 : 0
      least = Math.min(least, 1 - (px * ex + py * ey) / (ex * ex + ey * ey || 1))
    })
    return Math.max(0, least)
  })
  const sum = weights.reduce((a, b) => a + b, 0)
  if (sum < 1e-6) return [{ clip: spots[0].clip, weight: 1, slow: spots[0].slow }]
  return spots.flatMap(({ clip, slow }, i) => (weights[i] > 0 ? [{ clip, slow, weight: weights[i] / sum }] : []))
}
