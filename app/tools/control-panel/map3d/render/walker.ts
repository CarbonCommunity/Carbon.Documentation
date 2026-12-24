import type { CollisionWorld, Contact } from './collision-world'
import type { Movement } from './player-motion'

/** What the walker is told to do. Turning is by yaw and pitch, in radians, facing +Z at 0 (Unity space). */
export interface WalkInput {
  forward: number
  right: number
  yaw: number
  pitch: number
  run: boolean
  duck: boolean
  /** Held: jumps once per press on land, swims up in water. */
  jump: boolean
}

export interface WalkGround {
  heightAt(x: number, z: number): number
  waterAt(x: number, z: number): number
}

// All of these are the game's own: metres, seconds, degrees.
const WALK_SPEED = 2.8
const RUN_SPEED = 5.5
const DUCK_SPEED = 1.7
const JUMP_SPEED = 9
const FLY_SPEED = 10
const FLY_FAST = 50
const FLY_SLOW = 2
const GRAVITY = 9.81 * 2.5
const SWIM_GRAVITY = 9.81 * 0.1
const MOST_SPEED = 50
const RADIUS = 0.5
const HEIGHT = 1.8
const HEIGHT_DUCKED = 1.1
export const EYES = 1.5
const EYES_DUCKED = 0.9
const STEP_HEIGHT = 0.5
const WALK_ANGLE = 50
const CLIMB_ANGLE = 60
/** Some ladders end just over the head: arms reach up for them. */
const LADDER_REACH = 0.4
const SWIM_ENTER = 1.17
const SWIM_LEAVE = 0.9

/** The game's own step: how high a jump gets depends on it. */
const STEP = 1 / 32
/** The farthest the body moves between two looks at what it touches. */
const MOVE_MOST = 0.2
/** On its way down a slope or stairs the body keeps to the ground this far below. */
const SNAP = 0.35
/** Ground more than this above the feet is overhead: the walker is under it, not in it. */
const GROUND_THICK = 1.2
/** Falling this long under the ground means there was nothing to land on. */
const LOST_AFTER = 4
const SPHERES = 4
/** Knees give with this part of the speed of a fall, but not faster than that (m/s), and straighten again at this rate. */
const DIP_PART = 0.38
const DIP_MOST = 5
const DIP_RATE = 12

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1)
const towards = (rate: number, dt: number) => clamp(rate * dt, 0, 1)

/**
 * Someone on foot, moving the way the game's player does: a capsule that walks, runs, crouches, jumps, climbs
 * ladders, slides off what is too steep and swims. It works in Unity space, in steps of its own, so it moves the
 * same at any frame rate.
 */
export class Walker {
  /** Where the feet are. */
  x = 0
  y = 0
  z = 0
  private vx = 0
  private vy = 0
  private vz = 0
  private px = 0
  private py = 0
  private pz = 0
  private rest = 0
  private time = 10
  private groundAngle = 0
  private nx = 0
  private ny = 1
  private nz = 0
  private groundTime = 0
  private jumpTime = -10
  private landTime = -10
  private isJumping = false
  private wasInAir = false
  private wantsJump = false
  private wasJumpHeld = false
  private isOnLadder = false
  isSwimming = false
  ducking = 0
  private forcedDuck = 0
  /** Eyes above the feet, following the body smoothly. */
  private eyes = EYES
  /** What is left to smooth over of a step up or down. */
  private bump = 0
  /** How far the knees give after a fall, and how fast. */
  dip = 0
  private dipSpeed = 0
  /** How fast it came down so far (m/s). */
  private fall = 0

  constructor(private readonly ground: WalkGround) {}

  place(x: number, y: number, z: number) {
    this.x = this.px = x
    this.y = this.py = y
    this.z = this.pz = z
    this.vx = this.vy = this.vz = 0
    this.rest = this.bump = this.groundAngle = this.ducking = this.forcedDuck = 0
    this.dip = this.dipSpeed = this.fall = 0
    this.eyes = EYES
    this.isJumping = this.wasInAir = this.isSwimming = this.isOnLadder = false
    this.groundTime = this.time
    // The key that is still held from before doesn't count.
    this.wasJumpHeld = true
  }

  update(input: WalkInput, world: CollisionWorld | null, dt: number, eye: { x: number; y: number; z: number }) {
    if (input.jump && !this.wasJumpHeld) {
      this.wantsJump = true
    }
    this.wasJumpHeld = input.jump
    this.rest = Math.min(this.rest + dt, 0.25)
    if (this.y < this.ground.heightAt(this.x, this.z) - GROUND_THICK && !world?.covers(this.x, this.z)) {
      // Under the ground nothing but models holds anyone up, and what is here hasn't loaded yet. Anywhere else the ground does.
      this.rest = 0
      this.wantsJump = false
    }
    while (this.rest >= STEP) {
      this.rest -= STEP
      this.px = this.x
      this.py = this.y
      this.pz = this.z
      this.step(input, world?.ready ? world : null)
      this.wantsJump = false
    }
    this.eyes = lerp(this.eyes, lerp(EYES, EYES_DUCKED, this.ducking), 1 - Math.exp(-9 * dt))
    this.bump *= Math.exp(-14 * dt)
    // A spring that doesn't swing, worked out exactly, so it's the same at any frame rate.
    const push = this.dipSpeed + DIP_RATE * this.dip
    const left = Math.exp(-DIP_RATE * dt)
    this.dip = (this.dip + push * dt) * left
    this.dipSpeed = (this.dipSpeed - DIP_RATE * push * dt) * left
    const part = this.rest / STEP
    eye.x = lerp(this.px, this.x, part)
    eye.y = lerp(this.py, this.y, part) + this.eyes + this.bump + this.dip
    eye.z = lerp(this.pz, this.z, part)
  }

  /** Through walls and ground, the way it looks. Jump goes up, crouching goes slower. */
  fly(input: WalkInput, dt: number, eye: { x: number; y: number; z: number }) {
    const [sin, cos, flat] = [Math.sin(input.yaw), Math.cos(input.yaw), Math.cos(input.pitch)]
    const x = sin * flat * input.forward + cos * input.right
    const y = Math.sin(input.pitch) * input.forward + (input.jump ? 1 : 0)
    const z = cos * flat * input.forward - sin * input.right
    const speed = (input.run ? FLY_FAST : input.duck ? FLY_SLOW : FLY_SPEED) / Math.max(1, Math.hypot(x, y, z))
    const k = towards(12, dt)
    this.vx += (x * speed - this.vx) * k
    this.vy += (y * speed - this.vy) * k
    this.vz += (z * speed - this.vz) * k
    this.x = this.px = this.x + this.vx * dt
    this.y = this.py = this.y + this.vy * dt
    this.z = this.pz = this.z + this.vz * dt
    this.isSwimming = false
    this.eyes = lerp(this.eyes, EYES, towards(8, dt))
    this.bump = this.dip = this.dipSpeed = 0
    eye.x = this.x
    eye.y = this.y + this.eyes
    eye.z = this.z
  }

  /** What the body does, for someone whose eyes are there. */
  movement(input: WalkInput, eye: { x: number; y: number; z: number }): Movement {
    const { x, y, z } = eye
    const { eyes, dip, vx, vy, vz, isJumping, isOnLadder, isSwimming } = this
    // Through the step itself, as falling off something is only known after it.
    const airTime = this.wasInAir ? this.time - this.groundTime : 0
    return { x, y: y - eyes, z, eyes, bump: this.bump + dip, yaw: input.yaw, pitch: input.pitch, vx, vy, vz, isDucking: this.ducking > 0.5, isJumping, airTime, isOnLadder, isSwimming }
  }

  private step(input: WalkInput, world: CollisionWorld | null) {
    this.time += STEP
    const { time } = this
    const sin = Math.sin(input.yaw)
    const cos = Math.cos(input.yaw)

    // In tunnels the sea is overhead, not around the walker.
    const terrain = this.ground.heightAt(this.x, this.z)
    const depth = terrain > this.y + 1.5 ? 0 : this.ground.waterAt(this.x, this.z) - this.y
    const wasSwimming = this.isSwimming
    this.isSwimming = depth > (wasSwimming ? SWIM_LEAVE : SWIM_ENTER)
    if (this.isSwimming && !wasSwimming) {
      this.vx *= 0.1
      this.vy *= 0.1
      this.vz *= 0.1
    }

    const isDirected = input.forward !== 0 || input.right !== 0
    const isAtLadder = !!world?.isAtLadder(this.x, this.y, this.z, RADIUS, this.height + LADDER_REACH)
    this.isOnLadder = isAtLadder && time - this.jumpTime > 0.4 && (this.isOnLadder || (isDirected && !input.jump))

    const isStanding = this.groundAngle <= WALK_ANGLE && !this.isJumping && !this.isSwimming
    const isClimbing = !isStanding && this.groundAngle <= CLIMB_ANGLE && !this.isJumping && !this.isSwimming
    const isSliding = !isStanding && !isClimbing && this.groundAngle <= 90 && !this.isJumping && !this.isSwimming
    const isTouching = isStanding || isClimbing || isSliding
    if (isTouching) {
      if (this.wasInAir && time - this.groundTime > 0.3) {
        this.landTime = time
        this.dipSpeed -= Math.min(DIP_MOST, this.fall * DIP_PART)
      }
      this.groundTime = time
    }
    this.wasInAir = !isTouching && !this.isSwimming && !this.isOnLadder
    // From before the ground stops it.
    this.fall = this.wasInAir ? Math.max(0, -this.vy) : 0

    // Only straight ahead can be run, and not in the moment after landing.
    const wantsRun = input.run && input.forward > 0 && input.right === 0 && time - this.landTime > 0.2
    const isSlowed = this.isSwimming || this.isOnLadder
    this.ducking = isSlowed ? 0 : input.duck ? 1 : this.forcedDuck
    const running = wantsRun ? lerp(1, 0.6, clamp(this.groundAngle / WALK_ANGLE, 0, 1)) : 0

    let tx = 0
    let ty = 0
    let tz = 0
    if (isSlowed) {
      const flat = Math.cos(input.pitch)
      const rise = Math.sin(input.pitch)
      tx = sin * flat * input.forward + cos * input.right
      ty = rise * input.forward
      tz = cos * flat * input.forward - sin * input.right
      if (this.isOnLadder) {
        if (input.forward > 0 && rise > -0.5) {
          ty += 1
        }
      } else {
        if (input.jump) {
          ty += 1
        }
        ty = Math.min(ty, clamp((depth / HEIGHT - 0.65) / 0.35, 0, 1))
      }
    } else {
      tx = sin * input.forward + cos * input.right
      tz = cos * input.forward - sin * input.right
    }
    let speed = lerp(lerp(WALK_SPEED, RUN_SPEED, running), DUCK_SPEED, this.ducking)
    if (isSlowed) {
      speed = input.run && input.forward > 0 ? DUCK_SPEED : DUCK_SPEED * 0.5
    }
    const length = Math.hypot(tx, ty, tz)
    const scale = length > 1e-6 ? speed / length : 0
    tx *= scale
    ty *= scale
    tz *= scale

    let hasJumped = false
    if (this.wantsJump && this.canJump(world)) {
      if (this.isOnLadder) {
        const flat = Math.cos(input.pitch)
        this.vx += sin * flat * JUMP_SPEED
        this.vy += Math.sin(input.pitch) * JUMP_SPEED
        this.vz += cos * flat * JUMP_SPEED
      } else {
        this.vy = Math.max(this.vy, 0) + JUMP_SPEED
      }
      this.jumpTime = time
      this.isJumping = true
      this.isOnLadder = false
      hasJumped = true
    } else if (this.isSwimming && input.jump && isDirected && time - this.jumpTime > 0.25 && world && this.isAtLedge(world, sin, cos, depth)) {
      this.vy = JUMP_SPEED * 0.8
      this.jumpTime = time
    }

    const isOnGround = (isStanding || isClimbing) && !hasJumped && !this.isOnLadder
    if (this.isOnLadder) {
      const k = towards(20, STEP)
      this.vx += (tx - this.vx) * k
      this.vy += (ty - this.vy) * k
      this.vz += (tz - this.vz) * k
    } else if (isOnGround) {
      if (this.stepUp(world, tx, tz)) {
        const most = Math.min(1, WALK_SPEED / Math.max(speed, 1e-6))
        tx *= most
        tz *= most
      }
      // Too steep to walk: moving into the slope gets nowhere, along it does.
      const flat = Math.hypot(this.nx, this.nz)
      if (flat > 1e-6) {
        const gx = this.nx / flat
        const gz = this.nz / flat
        const into = Math.max(0, -(gx * tx + gz * tz)) * clamp(this.groundAngle - WALK_ANGLE + 0.5, 0, 1)
        tx += gx * into
        tz += gz * into
      }
      this.vx = tx
      this.vy = Math.min(0, this.vy)
      this.vz = tz
    } else if (this.isSwimming) {
      const k = towards(5, STEP)
      this.vx += (tx - this.vx) * k
      this.vy += (ty - this.vy) * k - SWIM_GRAVITY * STEP
      this.vz += (tz - this.vz) * k
    } else {
      const k = towards(3, STEP)
      this.vx += (tx - this.vx) * k
      this.vz += (tz - this.vz) * k
    }
    if (!this.isOnLadder && !this.isSwimming && (!isStanding || hasJumped)) {
      this.vy -= GRAVITY * STEP
    }
    const total = Math.hypot(this.vx, this.vy, this.vz)
    if (total > MOST_SPEED) {
      const k = MOST_SPEED / total
      this.vx *= k
      this.vy *= k
      this.vz *= k
    }

    this.groundAngle = Infinity
    this.nx = this.nz = 0
    this.ny = 1
    const moves = Math.max(1, Math.ceil((Math.min(total, MOST_SPEED) * STEP) / MOVE_MOST))
    for (let i = 0; i < moves; i++) {
      this.x += (this.vx * STEP) / moves
      this.y += (this.vy * STEP) / moves
      this.z += (this.vz * STEP) / moves
      this.settle(world)
    }
    if (isOnGround && this.groundAngle > WALK_ANGLE) {
      this.followDown(world)
    }
    this.isJumping = this.vy > 0 && !this.isSwimming && !this.isOnLadder && (this.groundAngle > 90 || this.vy > 1) && time - this.jumpTime < 1
    this.forcedDuck = this.headroom(world)

    if (time - this.groundTime > LOST_AFTER && this.wasInAir && this.y < this.ground.heightAt(this.x, this.z) - 5) {
      this.place(this.x, this.ground.heightAt(this.x, this.z), this.z)
    }
  }

  private get height() {
    return this.isSwimming ? HEIGHT_DUCKED : lerp(HEIGHT, HEIGHT_DUCKED, this.ducking)
  }

  private canJump(world: CollisionWorld | null) {
    const { time } = this
    if (time - this.jumpTime < 0.5) return false
    if (this.isOnLadder) return true
    if (this.isSwimming || time - this.groundTime > 0.1 || time - this.landTime < 0.1) return false
    // Not from under something low.
    return this.ducking < 0.5 || !world || world.raycast(this.x, this.y + HEIGHT_DUCKED / 2, this.z, 0, 1, 0, HEIGHT - HEIGHT_DUCKED / 2) === null
  }

  /** Something to climb out of the water onto. */
  private isAtLedge(world: CollisionWorld, sin: number, cos: number, depth: number) {
    const eye = this.y + EYES + 0.25
    if (depth > EYES + 0.25 || world.raycast(this.x, eye, this.z, sin, 0, cos, RADIUS * 1.1)) {
      return false
    }
    return world.raycast(this.x + sin * RADIUS * 1.1, eye, this.z + cos * RADIUS * 1.1, 0, -1, 0, 1) !== null
  }

  private stepUp(world: CollisionWorld | null, tx: number, tz: number) {
    const speed = Math.hypot(tx, tz)
    if (!world || speed < 0.1) {
      return false
    }
    const dx = tx / speed
    const dz = tz / speed
    const reach = RADIUS + 0.15
    // Anything from the soles to just under the tallest step, as ledges often have nothing below them.
    let isBlocked = false
    for (const h of [0.02, 0.18, 0.34]) {
      const hit = world.raycast(this.x, this.y + h, this.z, dx, 0, dz, reach)
      if (hit && Math.abs(hit.ny) < 0.55) {
        isBlocked = true
        break
      }
    }
    if (!isBlocked || world.raycast(this.x, this.y + STEP_HEIGHT, this.z, dx, 0, dz, reach)) {
      return false
    }
    const top = world.raycast(this.x + dx * reach, this.y + STEP_HEIGHT, this.z + dz * reach, 0, -1, 0, STEP_HEIGHT)
    if (!top || Math.abs(top.ny) < 0.7) {
      return false
    }
    const rise = STEP_HEIGHT - top.distance
    if (rise < 0.02) {
      return false
    }
    const x = this.x + dx * 0.05
    const y = this.y + rise * 1.05
    const z = this.z + dz * 0.05
    const { height } = this
    for (const h of [RADIUS, height - RADIUS]) {
      if (world.touches(x, y + h, z, RADIUS - 0.02)) {
        return false
      }
    }
    this.bump -= y - this.y
    this.py += y - this.y
    this.x = x
    this.y = y
    this.z = z
    return true
  }

  private readonly touch = (contact: Contact) => {
    const { nx, ny, nz } = contact
    // What holds the feet up.
    if (contact.y <= this.y + RADIUS && ny > 0) {
      const angle = (Math.acos(Math.min(1, ny)) * 180) / Math.PI
      if (angle < this.groundAngle) {
        this.groundAngle = angle
        this.nx = nx
        this.ny = ny
        this.nz = nz
      }
    }
    const into = this.vx * nx + this.vy * ny + this.vz * nz
    if (into < 0) {
      this.vx -= nx * into
      this.vy -= ny * into
      this.vz -= nz * into
    }
  }

  /** Moves the body out of whatever it is in. */
  private settle(world: CollisionWorld | null) {
    const out = this.pushed
    const { height } = this
    for (let round = 0; round < 4; round++) {
      let hasMoved = false
      if (world) {
        for (let i = 0; i < SPHERES; i++) {
          const h = RADIUS + ((height - RADIUS * 2) * i) / (SPHERES - 1)
          if (world.pushSphere(this.x, this.y + h, this.z, RADIUS, out, this.touch)) {
            hasMoved = true
            this.x = out[0]
            this.y = out[1] - h
            this.z = out[2]
          }
        }
      }
      if (this.settleOnTerrain(world)) {
        hasMoved = true
      }
      if (!hasMoved) {
        break
      }
    }
  }

  private settleOnTerrain(world: CollisionWorld | null) {
    const height = this.ground.heightAt(this.x, this.z)
    if (this.y > height + RADIUS || this.y < height - GROUND_THICK || world?.isInOpening(this.x, this.y, this.z, RADIUS, this.height)) {
      return false
    }
    const e = 0.5
    let nx = this.ground.heightAt(this.x - e, this.z) - this.ground.heightAt(this.x + e, this.z)
    let nz = this.ground.heightAt(this.x, this.z - e) - this.ground.heightAt(this.x, this.z + e)
    const l = Math.hypot(nx, 2 * e, nz)
    nx /= l
    nz /= l
    const ny = (2 * e) / l
    const inside = RADIUS - (this.y + RADIUS - height) * ny
    if (inside <= 0) {
      return false
    }
    // Upwards, as sliding down every slope a little at a time is not standing on it.
    this.y += inside / ny
    this.contact.y = this.y
    this.contact.nx = nx
    this.contact.ny = ny
    this.contact.nz = nz
    this.touch(this.contact)
    return inside > 1e-4
  }

  /** Keeps to stairs and slopes on the way down instead of hopping off them. */
  private followDown(world: CollisionWorld | null) {
    const { x, y, z, vx, vy, vz } = this
    for (let d = 0.05; d <= SNAP + 1e-6; d += 0.1) {
      this.y = y - d
      this.settle(world)
      if (this.groundAngle <= WALK_ANGLE && this.y <= y + 1e-3) {
        this.bump += y - this.y
        this.py -= y - this.y
        this.x = x
        this.z = z
        this.vx = vx
        this.vy = 0
        this.vz = vz
        return
      }
    }
    this.x = x
    this.y = y
    this.z = z
    this.vx = vx
    this.vy = vy
    this.vz = vz
  }

  /** How far it has to crouch to fit where it is, 0 to 1. */
  private headroom(world: CollisionWorld | null) {
    if (!world) {
      return 0
    }
    const radius = RADIUS - 0.1
    for (let i = 0; i <= 4; i++) {
      const height = lerp(HEIGHT_DUCKED, HEIGHT, i / 4)
      if (world.touches(this.x, this.y + height - radius + 0.05, this.z, radius)) {
        return 1 - Math.max(0, i - 1) / 4
      }
    }
    return 0
  }

  private readonly pushed = new Float64Array(3)
  private readonly contact: Contact = { y: 0, nx: 0, ny: 1, nz: 0 }
}
