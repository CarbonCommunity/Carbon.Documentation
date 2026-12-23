import * as THREE from 'three'
import { type Axes, type ColorRange, type EffectData, type EffectSystem, type Range, SAMPLES } from '../effect'

/** The most time a step can have. */
const STEP = 1 / 30
const GRAVITY = -9.81
const TURN = Math.PI * 2
/** Sub-emitters that emit at the same time, for each system. */
const MOST_EMITTERS = 200

const enum Shape {
  Sphere = 0,
  SphereShell = 1,
  Hemisphere = 2,
  HemisphereShell = 3,
  Cone = 4,
  Box = 5,
  Mesh = 6,
  ConeShell = 7,
  ConeVolume = 8,
  ConeVolumeShell = 9,
  Circle = 10,
  CircleEdge = 11,
  Edge = 12,
  MeshRenderer = 13,
  SkinnedMeshRenderer = 14,
  BoxShell = 15,
  BoxEdge = 16,
  Donut = 17,
  Rectangle = 18,
}

const enum When {
  Birth = 0,
  Collision = 1,
  Death = 2,
}

const INHERIT_COLOR = 1
const INHERIT_SIZE = 2
const INHERIT_ROTATION = 4

export interface Particle {
  /** Below the root of the effect, like everything here. */
  position: THREE.Vector3
  /** Without what its curves add to it. */
  velocity: THREE.Vector3
  /** How it really moved last. */
  motion: THREE.Vector3
  rotation: THREE.Vector3
  startSize: THREE.Vector3
  size: THREE.Vector3
  startColor: THREE.Vector4
  color: THREE.Vector4
  age: number
  lifetime: number
  /** 0 to 1. What is different for each particle comes from this. */
  seed: number
  frame: number
  /** What it turns around, for meshes that only have one angle. */
  axis: THREE.Vector3
  isAbove: boolean
}

interface Emitter {
  time: number
  /** Not emitted yet: a part of one. */
  due: number
  seed: number
  parent: Particle | null
  /** Where it is, for one that comes from a particle. */
  origin: THREE.Vector3
  velocity: THREE.Vector3
  color: THREE.Vector4 | null
  size: number
  rotation: THREE.Vector3 | null
  isDone: boolean
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** Another number from 0 to 1 for each use of the same seed. */
const chance = (seed: number, use: number) => {
  const x = Math.sin(seed * 9301.7 + use * 78.233) * 43758.5453
  return x - Math.floor(x)
}

function along(values: number | Float32Array, time: number) {
  if (typeof values === 'number') {
    return values
  }
  const at = Math.min(Math.max(time, 0), 1) * (SAMPLES - 1)
  const low = Math.min(Math.floor(at), SAMPLES - 2)
  return mix(values[low], values[low + 1], at - low)
}

const read = ({ min, max }: Range, time: number, part: number) => (min === max ? along(max, time) : mix(along(min, time), along(max, time), part))

function readColor({ min, max, isRandom }: ColorRange, time: number, part: number, out: THREE.Vector4) {
  const at = Math.min(Math.max(isRandom ? part : time, 0), 1) * (SAMPLES - 1)
  const low = Math.min(Math.floor(at), SAMPLES - 2)
  const channel = (values: Float32Array, i: number) => mix(values[low * 4 + i], values[low * 4 + 4 + i], at - low)
  const value = (i: number) => (min === max ? channel(max, i) : mix(channel(min, i), channel(max, i), part))
  return out.set(value(0), value(1), value(2), value(3))
}

const isNothing = (x: Range) => x.min === 0 && x.max === 0

/** What a mesh emits from. */
export type ShapeMesh = { positions: Float32Array; normals: Float32Array | null }

/** One of an effect's particle systems, the way Unity runs it. */
export class ParticleSystem {
  readonly particles: Particle[] = []
  private emitters: Emitter[] = []
  private subs: { system: ParticleSystem; event: number; probability: number; inherits: number }[] = []
  private readonly place: THREE.Matrix4
  private readonly turn: THREE.Matrix4
  /** `place` without where it is. */
  private readonly stretch: THREE.Matrix3
  private readonly shapeMatrix = new THREE.Matrix4()
  private readonly shapeTurn = new THREE.Matrix4()
  private delay = 0

  constructor(
    readonly data: EffectSystem,
    private readonly mesh: ShapeMesh | null
  ) {
    this.place = new THREE.Matrix4().fromArray(data.matrix)
    this.turn = new THREE.Matrix4().extractRotation(this.place)
    this.stretch = new THREE.Matrix3().setFromMatrix4(this.place)
    if (data.shape) {
      this.shapeMatrix.fromArray(data.shape.matrix)
      this.shapeTurn.extractRotation(this.shapeMatrix)
    }
  }

  link(all: ParticleSystem[]) {
    this.subs = this.data.subs.map((x) => ({ ...x, system: all[x.system] }))
  }

  /** How its own axes stand. */
  get rotation() {
    return this.turn
  }

  get isFinished() {
    return this.particles.length === 0 && this.emitters.every((x) => x.isDone)
  }

  restart() {
    this.particles.length = 0
    this.emitters = []
    this.delay = this.data.isPrewarmed && this.data.isLooping ? 0 : Math.max(0, read(this.data.delay, 0, Math.random()))
    if (!this.data.isSub) {
      this.addEmitter()
    }
  }

  /** Has looping ones that start in the middle of it be there. */
  prewarm() {
    if (this.data.isPrewarmed && this.data.isLooping && !this.data.isSub) {
      const seconds = Math.min(this.data.duration, 20)
      for (let time = 0; time < seconds; time += STEP) {
        this.step(STEP)
      }
    }
  }

  private addEmitter(from: Partial<Emitter> = {}) {
    if (this.emitters.length >= MOST_EMITTERS) {
      return
    }
    this.emitters.push({
      time: 0,
      due: 0,
      seed: Math.random(),
      parent: null,
      origin: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      color: null,
      size: 1,
      rotation: null,
      isDone: false,
      ...from,
    })
  }

  private startSubs(event: number, particle: Particle) {
    for (const { system, event: on, probability, inherits } of this.subs) {
      if (on === event && Math.random() <= probability) {
        system.addEmitter({
          parent: event === When.Birth ? particle : null,
          origin: particle.position.clone(),
          velocity: particle.motion.clone(),
          color: inherits & INHERIT_COLOR ? particle.color.clone() : null,
          size: inherits & INHERIT_SIZE ? particle.size.x : 1,
          rotation: inherits & INHERIT_ROTATION ? particle.rotation.clone() : null,
        })
      }
    }
  }

  advance(seconds: number) {
    let left = seconds * this.data.speed
    while (left > 1e-6) {
      const step = Math.min(left, STEP)
      this.step(step)
      left -= step
    }
  }

  private step(seconds: number) {
    this.move(seconds)
    if (this.delay > 0) {
      this.delay -= seconds
      return
    }
    for (const emitter of this.emitters) {
      if (!emitter.isDone) {
        this.emit(emitter, seconds)
      }
    }
    if (this.data.isSub) {
      this.emitters = this.emitters.filter((x) => !x.isDone)
    }
  }

  // ---------- Starting ----------

  private emit(emitter: Emitter, seconds: number) {
    const { duration, isLooping, rate, bursts } = this.data
    if (emitter.parent) {
      if (emitter.parent.age >= emitter.parent.lifetime) {
        emitter.isDone = true
        return
      }
      emitter.origin.copy(emitter.parent.position)
      emitter.velocity.copy(emitter.parent.motion)
    }
    const from = emitter.time
    // A short one can go round more than once in a step.
    const to = isLooping ? from + seconds : Math.min(from + seconds, duration)
    for (const [i, burst] of bursts.entries()) {
      // The first one is at the very start.
      const first = from === 0 ? -1 : from
      for (let round = isLooping ? Math.floor(from / duration) : 0; round * duration <= to; round++) {
        const start = round * duration + burst.time
        const cycles = burst.cycles || Math.ceil(duration / burst.interval)
        const next = Math.max(0, Math.floor((first - start) / burst.interval) + 1)
        for (let cycle = next; cycle < cycles; cycle++) {
          const at = start + cycle * burst.interval
          if (at > to || at - round * duration > duration) {
            break
          }
          if (Math.random() <= burst.probability) {
            const count = Math.round(read(burst.count, (at % duration) / duration, chance(emitter.seed, i + round * 7 + cycle)))
            for (let n = 0; n < count; n++) {
              this.add(emitter, at, to - at, count > 1 ? n / count : 0)
            }
          }
        }
        if (!isLooping) {
          break
        }
      }
    }
    if (!isNothing(rate)) {
      emitter.due += Math.max(0, read(rate, (from % duration) / duration, chance(emitter.seed, Math.floor(from / duration)))) * (to - from)
      const count = Math.floor(emitter.due)
      emitter.due -= count
      for (let n = 0; n < count; n++) {
        const at = mix(from, to, (n + 1) / (count + 1))
        this.add(emitter, at, to - at, (n + 0.5) / count)
      }
    }
    emitter.time = to
    if (!isLooping && to >= duration) {
      emitter.isDone = true
    }
  }

  private add(emitter: Emitter, time: number, age: number, spread: number) {
    const { data } = this
    if (this.particles.length >= data.maxParticles) {
      return
    }
    const seed = Math.random()
    const at = (time % data.duration) / data.duration
    const lifetime = read(data.lifetime, at, chance(seed, 0))
    if (!(lifetime > 0)) {
      return
    }
    const { position, direction } = this.start(time, spread)
    // Something else says where a sub-emitter is.
    if (data.isSub) {
      position.applyMatrix3(this.stretch).add(emitter.origin)
    } else {
      position.applyMatrix4(this.place)
    }
    direction.transformDirection(this.turn)
    const velocity = direction.clone().multiplyScalar(read(data.startSpeed, at, chance(seed, 1)) * data.scale)
    if (!isNothing(data.inherited)) {
      velocity.addScaledVector(emitter.velocity, read(data.inherited, 0, chance(seed, 2)))
    }
    const x = read(data.startSize[0], at, chance(seed, 3)) * data.scale * emitter.size
    const startSize = data.hasSize3
      ? new THREE.Vector3(x, read(data.startSize[1], at, chance(seed, 3)) * data.scale * emitter.size, read(data.startSize[2], at, chance(seed, 3)) * data.scale * emitter.size)
      : new THREE.Vector3(x, x, x)
    const flip = chance(seed, 5) < data.flipRotation ? -1 : 1
    const rotation = new THREE.Vector3(
      data.hasRotation3 ? read(data.startRotation[0], at, chance(seed, 4)) * flip : 0,
      data.hasRotation3 ? read(data.startRotation[1], at, chance(seed, 6)) * flip : 0,
      read(data.startRotation[2], at, chance(seed, 7)) * flip
    )
    if (emitter.rotation) {
      rotation.add(emitter.rotation)
    }
    const startColor = readColor(data.startColor, at, chance(seed, 8), new THREE.Vector4())
    if (emitter.color) {
      startColor.multiply(emitter.color)
    }
    const axis = new THREE.Vector3(0, 1, 0).cross(direction)
    const particle: Particle = {
      position,
      velocity,
      motion: velocity.clone(),
      rotation,
      startSize,
      size: startSize.clone(),
      startColor,
      color: startColor.clone(),
      age: 0,
      lifetime,
      seed,
      frame: 0,
      axis: axis.lengthSq() > 1e-6 ? axis.normalize() : axis.set(1, 0, 0),
      isAbove: position.y > -0.001,
    }
    this.particles.push(particle)
    this.moveOne(particle, age)
    this.startSubs(When.Birth, particle)
  }

  /** Where a particle starts and which way it goes, in the system's own axes. */
  private start(time: number, spread: number) {
    const { shape } = this.data
    const position = new THREE.Vector3()
    const direction = new THREE.Vector3(0, 0, 1)
    if (!shape) {
      return { position, direction }
    }
    const { type, radius, thickness, angle } = shape
    const turn = this.arc(time, spread)
    /** Evenly spread over what isn't left empty in the middle. */
    const reach = (dimensions: number) => {
      const inner = 1 - thickness
      return Math.pow(mix(inner ** dimensions, 1, Math.random()), 1 / dimensions)
    }
    switch (type) {
      case Shape.Sphere:
      case Shape.SphereShell:
      case Shape.Hemisphere:
      case Shape.HemisphereShell: {
        direction.randomDirection()
        if (type === Shape.Hemisphere || type === Shape.HemisphereShell) {
          direction.z = Math.abs(direction.z)
        }
        position.copy(direction).multiplyScalar(radius * reach(3))
        break
      }
      case Shape.Cone:
      case Shape.ConeShell:
      case Shape.ConeVolume:
      case Shape.ConeVolumeShell: {
        const out = reach(2)
        const tilt = Math.min(angle, Math.PI / 2) * out
        position.set(Math.cos(turn) * out * radius, Math.sin(turn) * out * radius, 0)
        direction.set(Math.cos(turn) * Math.sin(tilt), Math.sin(turn) * Math.sin(tilt), Math.cos(tilt))
        if (type === Shape.ConeVolume || type === Shape.ConeVolumeShell) {
          position.addScaledVector(direction, Math.random() * shape.length)
        }
        break
      }
      case Shape.Circle:
      case Shape.CircleEdge:
        direction.set(Math.cos(turn), Math.sin(turn), 0)
        position.copy(direction).multiplyScalar(radius * reach(2))
        break
      case Shape.Donut: {
        const around = Math.random() * TURN
        const out = shape.donutRadius * reach(2)
        direction.set(Math.cos(turn) * Math.cos(around), Math.sin(turn) * Math.cos(around), Math.sin(around))
        position.set(Math.cos(turn) * radius, Math.sin(turn) * radius, 0).addScaledVector(direction, out)
        break
      }
      case Shape.Edge:
        position.x = (Math.random() * 2 - 1) * radius
        direction.set(0, 1, 0)
        break
      case Shape.Box:
        position.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        break
      case Shape.BoxShell:
      case Shape.BoxEdge: {
        position.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        const side = Math.floor(Math.random() * 3)
        position.setComponent(side, Math.random() < 0.5 ? -0.5 : 0.5)
        if (type === Shape.BoxEdge) {
          position.setComponent((side + 1) % 3, Math.random() < 0.5 ? -0.5 : 0.5)
        }
        break
      }
      case Shape.Rectangle:
        position.set(Math.random() - 0.5, Math.random() - 0.5, 0)
        break
      case Shape.Mesh:
      case Shape.MeshRenderer:
      case Shape.SkinnedMeshRenderer:
        if (this.mesh) {
          const vertex = Math.floor(Math.random() * (this.mesh.positions.length / 3)) * 3
          position.fromArray(this.mesh.positions, vertex)
          if (this.mesh.normals) {
            direction.fromArray(this.mesh.normals, vertex)
          }
        }
        break
    }
    if (shape.sphericalDirection > 0 && position.lengthSq() > 0) {
      direction.lerp(position.clone().normalize(), shape.sphericalDirection)
    }
    if (shape.randomDirection > 0) {
      direction.lerp(new THREE.Vector3().randomDirection(), shape.randomDirection)
    }
    if (shape.randomPosition > 0) {
      position.addScaledVector(new THREE.Vector3().randomDirection(), shape.randomPosition * Math.random())
    }
    position.applyMatrix4(this.shapeMatrix)
    direction.transformDirection(this.shapeTurn)
    return { position, direction }
  }

  private arc(time: number, spread: number) {
    const { arc, arcMode, arcSpeed } = this.data.shape!
    if (arcMode === 0) {
      return Math.random() * arc
    }
    if (arcMode === 3) {
      return spread * arc
    }
    const rounds = time * read(arcSpeed, 0, 0.5)
    const part = rounds - Math.floor(rounds)
    return arc * (arcMode === 2 && Math.floor(rounds) % 2 ? 1 - part : part)
  }

  // ---------- Moving ----------

  private move(seconds: number) {
    const { particles } = this
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i]
      this.moveOne(particle, seconds)
      if (particle.age >= particle.lifetime) {
        particles[i] = particles[particles.length - 1]
        particles.pop()
        this.startSubs(When.Death, particle)
      }
    }
  }

  private readonly added = new THREE.Vector3()
  private readonly spare = new THREE.Vector3()
  private readonly spareColor = new THREE.Vector4()

  /** What three curves say, turned to where the system looks unless they are about the world. */
  private vector(axes: Axes, at: number, seed: number, use: number, isWorld: boolean, out: THREE.Vector3) {
    out.set(read(axes[0], at, chance(seed, use)), read(axes[1], at, chance(seed, use + 1)), read(axes[2], at, chance(seed, use + 2)))
    return isWorld ? out : out.applyMatrix4(this.turn).multiplyScalar(this.data.scale)
  }

  private moveOne(p: Particle, seconds: number) {
    const { data } = this
    p.age += seconds
    const at = Math.min(p.age / p.lifetime, 1)
    const { seed, velocity } = p
    const { added, spare } = this

    if (!isNothing(data.gravity)) {
      velocity.y += GRAVITY * read(data.gravity, at, chance(seed, 10)) * seconds
    }
    if (data.force) {
      velocity.addScaledVector(this.vector(data.force.axes, at, seed, 11, data.force.isWorld, spare), seconds)
    }

    added.set(0, 0, 0)
    if (data.velocity) {
      this.vector(data.velocity.linear, at, seed, 14, data.velocity.isWorld, added)
      this.goAround(p, at, added)
    }
    const total = spare.copy(velocity).add(added)
    if (data.limit) {
      this.slow(p, at, total, seconds)
      velocity.copy(total).sub(added)
    }
    if (data.velocity) {
      total.multiplyScalar(read(data.velocity.modifier, at, chance(seed, 17)))
    }
    if (data.noise) {
      this.sway(p, at, total)
    }
    p.motion.copy(total)
    p.position.addScaledVector(total, seconds)
    if (data.collision) {
      this.land(p, at)
    }

    if (data.spin) {
      const flip = chance(seed, 5) < data.flipRotation ? -1 : 1
      p.rotation.x += read(data.spin[0], at, chance(seed, 18)) * flip * seconds
      p.rotation.y += read(data.spin[1], at, chance(seed, 19)) * flip * seconds
      p.rotation.z += read(data.spin[2], at, chance(seed, 20)) * flip * seconds
    }
    this.look(p, at)
  }

  /** Around the middle of the system, and away from it. */
  private goAround(p: Particle, at: number, added: THREE.Vector3) {
    const { orbital, offset, radial } = this.data.velocity!
    const isTurning = !orbital.every(isNothing)
    if (!isTurning && isNothing(radial)) {
      return
    }
    const middle = new THREE.Vector3(read(offset[0], at, 0.5), read(offset[1], at, 0.5), read(offset[2], at, 0.5)).applyMatrix4(this.place)
    const out = p.position.clone().sub(middle)
    if (isTurning) {
      const speed = this.vector(orbital, at, p.seed, 21, false, new THREE.Vector3())
      added.add(speed.cross(out))
    }
    if (out.lengthSq() > 1e-8) {
      added.addScaledVector(out.normalize(), read(radial, at, chance(p.seed, 24)) * this.data.scale)
    }
  }

  private slow(p: Particle, at: number, total: THREE.Vector3, seconds: number) {
    const limit = this.data.limit!
    // As much as Unity takes away in a frame, whatever the length of a step here.
    const dampen = 1 - Math.pow(1 - Math.min(limit.dampen, 1), seconds / STEP)
    if (limit.axes) {
      limit.axes.forEach((x, i) => {
        const most = Math.abs(read(x, at, chance(p.seed, 25))) * this.data.scale
        const value = total.getComponent(i)
        if (Math.abs(value) > most) {
          total.setComponent(i, mix(value, Math.sign(value) * most, dampen))
        }
      })
    } else {
      const most = Math.abs(read(limit.magnitude, at, chance(p.seed, 25))) * this.data.scale
      const speed = total.length()
      if (speed > most) {
        total.setLength(mix(speed, most, dampen))
      }
    }
    let drag = read(limit.drag, at, chance(p.seed, 26))
    const speed = total.length()
    if (drag > 0 && speed > 0) {
      if (limit.isDragBySize) {
        drag *= Math.PI * (Math.max(p.size.x, p.size.y) / 2) ** 2
      }
      if (limit.isDragBySpeed) {
        drag *= speed * speed
      }
      total.setLength(Math.max(0, speed - drag * seconds))
    }
  }

  private sway(p: Particle, at: number, total: THREE.Vector3) {
    const { strength, frequency, scroll, octaves, octaveScale, octaveMultiplier, position } = this.data.noise!
    const drift = read(scroll, at, 0.5) * p.age
    const weight = read(position, at, chance(p.seed, 27))
    let scale = frequency
    let part = weight
    for (let octave = 0; octave < octaves; octave++) {
      const [x, y, z] = [p.position.x * scale, p.position.y * scale, p.position.z * scale + drift]
      total.x += wave(x, y, z, 0) * read(strength[0], at, chance(p.seed, 28)) * part
      total.y += wave(x, y, z, 1) * read(strength[1], at, chance(p.seed, 28)) * part
      total.z += wave(x, y, z, 2) * read(strength[2], at, chance(p.seed, 28)) * part
      scale *= octaveScale
      part *= octaveMultiplier
    }
  }

  /** The game bounces them off the world. Here there is only the ground an effect stands on. */
  private land(p: Particle, at: number) {
    if (!p.isAbove || p.position.y > 0 || p.velocity.y >= 0) {
      return
    }
    const { dampen, bounce, lifetimeLoss } = this.data.collision!
    const kept = 1 - Math.min(1, Math.max(0, read(dampen, at, chance(p.seed, 29))))
    p.position.y = 0
    p.velocity.set(p.velocity.x * kept, -p.velocity.y * read(bounce, at, chance(p.seed, 30)) * kept, p.velocity.z * kept)
    p.motion.copy(p.velocity)
    p.age += p.lifetime * Math.max(0, read(lifetimeLoss, at, chance(p.seed, 31)))
    this.startSubs(When.Collision, p)
  }

  private look(p: Particle, at: number) {
    const { data } = this
    const { seed } = p
    p.size.copy(p.startSize)
    const resize = (axes: Axes, time: number, use: number) => {
      const x = read(axes[0], time, chance(seed, use))
      p.size.x *= x
      p.size.y *= axes[1] === axes[0] ? x : read(axes[1], time, chance(seed, use))
      p.size.z *= axes[2] === axes[0] ? x : read(axes[2], time, chance(seed, use))
    }
    const bySpeed = ([from, to]: [number, number]) => (to > from ? Math.min(Math.max((p.motion.length() - from) / (to - from), 0), 1) : 0)
    if (data.size) {
      resize(data.size, at, 32)
    }
    if (data.sizeBySpeed) {
      resize(data.sizeBySpeed.axes, bySpeed(data.sizeBySpeed.range), 33)
    }
    p.color.copy(p.startColor)
    if (data.color) {
      p.color.multiply(readColor(data.color, at, chance(seed, 34), this.spareColor))
    }
    if (data.colorBySpeed) {
      p.color.multiply(readColor(data.colorBySpeed.color, bySpeed(data.colorBySpeed.range), chance(seed, 35), this.spareColor))
    }
    if (data.frames) {
      const { columns, rows, row, frame, start, cycles, fps } = data.frames
      const count = row === null ? columns * rows : columns
      const first = read(start, at, chance(seed, 36)) * count
      const moved = fps ? p.age * fps : read(frame, (at * cycles) % 1 || (at >= 1 ? 1 : 0), chance(seed, 37)) * count
      const line = row === null ? 0 : row < 0 ? Math.floor(chance(seed, 38) * rows) : row
      p.frame = line * columns + ((first + moved) % count)
    }
  }
}

/** Soft waves without a pattern anyone would notice, -1 to 1. */
function wave(x: number, y: number, z: number, axis: number) {
  const o = axis * 17.31
  return (Math.sin(x * 2.1 + z * 1.7 + o + Math.sin(y * 1.9 + o) * 1.6) + Math.sin(y * 2.3 - x * 1.3 + o * 1.7 + Math.sin(z * 2.2 - o) * 1.4)) / 2
}

/** All of an effect's systems, one after another in the time they share. */
export class ParticleEffect {
  readonly systems: ParticleSystem[]

  constructor(data: EffectData, meshes: Map<string, ShapeMesh>) {
    this.systems = data.systems.map((x) => new ParticleSystem(x, (x.shape?.mesh && meshes.get(x.shape.mesh)) || null))
    this.systems.forEach((x) => x.link(this.systems))
    this.restart()
  }

  restart() {
    this.systems.forEach((x) => x.restart())
    this.systems.forEach((x) => x.prewarm())
  }

  advance(seconds: number) {
    this.systems.forEach((x) => x.advance(seconds))
  }

  /** Nothing is there any more, and nothing will come. */
  get isFinished() {
    return this.systems.every((x) => x.isFinished)
  }

  get count() {
    return this.systems.reduce((sum, x) => sum + x.particles.length, 0)
  }
}
