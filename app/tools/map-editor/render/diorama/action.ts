import * as THREE from 'three'
import type { LandPicture } from '../../terrain/land-picture'
import { EDGE, type GroundModel, ON_LAND } from './ground'
import { boxes, join } from './life'
import { LIT, type Light } from './light'
import type { Model } from './models'

/** Metres above the highest land around them. */
const PATROL_UP = 65
const CHINOOK_UP = 130
/** The chinook comes by this often, and takes this long from one edge of the view to the other (seconds). */
const EVERY = 46
const PASS = 30
const REACH = 88
/** Places where people shoot at each other at the same time. */
const FIGHTS = 6
const SHOTS = 256
const PUFFS = 400
const BULLET = 15
const ROCKET = 7

const enum Shot { Bullet, Heavy, Rocket }
const enum Puff { Muzzle, Dust, Blast, Trail }

const shotVertex = /* glsl */ `
attribute vec4 origin; attribute vec4 goal; uniform float now; varying vec2 at; varying float isRocket; varying float isHeavy;
void main() {
  at = position.xy;
  isRocket = step(1.5, goal.w);
  isHeavy = step(0.5, goal.w);
  vec3 way = goal.xyz - origin.xyz;
  float far = max(length(way), 0.01);
  way /= far;
  float head = (now - origin.w) * mix(${BULLET}.0, ${ROCKET}.0, isRocket);
  float tail = max(0.0, head - mix(0.55, 0.28, isRocket));
  bool isOver = head < 0.0 || tail > far;
  vec3 world = origin.xyz + way * mix(tail, min(head, far), position.y * 0.5 + 0.5);
  vec3 to = cameraPosition - world;
  // Never thinner than a pixel or so.
  float wide = max(mix(0.008, 0.012, isHeavy), length(to) * 0.00045);
  world += normalize(cross(way, to)) * position.x * wide;
  gl_Position = isOver ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const shotFragment = /* glsl */ `
varying vec2 at; varying float isRocket; varying float isHeavy;
void main() {
  float bright = (1.0 - at.x * at.x) * smoothstep(-1.0, 0.7, at.y);
  vec3 color = mix(mix(vec3(1.0, 0.86, 0.5), vec3(1.0, 0.62, 0.3), isHeavy), vec3(1.0, 0.75, 0.45), isRocket);
  gl_FragColor = vec4(color * bright, bright * 0.75);
}`

const puffVertex = /* glsl */ `
attribute vec4 origin; attribute vec4 kind; uniform float now; varying vec2 at; varying float age; varying float which; varying float own; varying vec3 world;
void main() {
  at = position.xy;
  which = kind.x;
  own = kind.z;
  age = (now - origin.w) / kind.w;
  float size = kind.y * (which < 0.5 ? 1.0 : 0.35 + 0.65 * sqrt(clamp(age, 0.0, 1.0)));
  world = origin.xyz + vec3(0.25, 1.0, 0.1) * age * kind.y * (which < 1.5 ? 0.25 : 0.9);
  vec3 to = normalize(cameraPosition - world);
  vec3 side = normalize(vec3(to.z, 0.0, -to.x));
  // A bit closer than it is, so the ground doesn't cut it in half.
  world += (side * at.x + cross(to, side) * at.y) * size + to * size * 0.5;
  gl_Position = age < 0.0 || age > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const puffFragment = /* glsl */ `${LIT}
uniform sampler2D noise; varying vec2 at; varying float age; varying float which; varying float own; varying vec3 world;
void main() {
  float r = length(at);
  float broken = texture2D(noise, at * 0.16 + own + vec2(0.0, -age * 0.12)).r;
  if (which < 0.5) {
    float glow = pow(max(0.0, 1.0 - r), 2.0) * (1.0 - age);
    gl_FragColor = vec4(vec3(1.0, 0.8, 0.45) * glow * 1.6, glow * 0.6);
    return;
  }
  float cover = smoothstep(1.0, 0.25, r + (broken - 0.5) * 1.5) * smoothstep(1.0, 0.35, age);
  vec3 smoke = which < 1.5 ? vec3(0.36, 0.31, 0.24) : mix(vec3(0.05), vec3(0.3), which > 2.5 ? 1.0 : age);
  float thick = which < 1.5 ? 0.55 : which < 2.5 ? 0.88 : 0.45;
  float fire = which > 1.5 && which < 2.5 ? smoothstep(0.32, 0.0, age) * smoothstep(1.1, 0.1, r + (broken - 0.5)) : 0.0;
  vec3 color = finish(smoke * (sun * 0.45 + sky * 0.9), world) * cover * thick;
  gl_FragColor = vec4(mix(color, mix(vec3(1.0, 0.42, 0.1), vec3(1.0, 0.92, 0.68), fire), fire), max(cover * thick, fire));
}`

/** What an aircraft takes of the light on the ground. */
const shadeVertex = /* glsl */ `${ON_LAND}
varying vec2 at;
void main() {
  at = uv - 0.5;
  vec4 place = modelMatrix * vec4(position, 1.0);
  place.y = max(texture2D(heights, onLand(place.xyz)).r, 0.0) * tall + 0.06;
  gl_Position = projectionMatrix * viewMatrix * place;
}`
const shadeFragment = 'uniform float night; varying vec2 at; void main() { gl_FragColor = vec4(0.02, 0.025, 0.035, smoothstep(0.5, 0.05, length(at)) * 0.38 * (1.0 - night)); }'

const lampVertex = 'uniform float ratio; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = 5.0 * ratio; }'
const lampFragment = 'uniform float now; uniform float night; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float glow = smoothstep(1.0, 0.0, r); float on = smoothstep(0.86, 0.9, fract(now * 0.9)); gl_FragColor = vec4(vec3(1.0, 0.16, 0.08) * glow * glow * on * mix(0.8, 1.4, night), 1.0); }'

/** Simple ones, for as long as Rust's files aren't open. In metres, with the front to -z. */
const patrolShape = () => join(boxes([[0, 1.9, -1.5, 2.3, 2.4, 6.4, [0.09, 0.1, 0.085]], [0, 2.1, -4.8, 1.5, 1.5, 1.6, [0.04, 0.05, 0.06]], [0, 2.7, 5, 0.8, 0.9, 7.5, [0.09, 0.1, 0.085]], [0, 3.7, 8.6, 0.3, 2.6, 1.3, [0.09, 0.1, 0.085]], [0, 1.5, -0.8, 5, 0.25, 1.3, [0.07, 0.08, 0.07]], [2, 1.2, -0.9, 0.7, 0.7, 2.2, [0.05, 0.05, 0.05]], [-2, 1.2, -0.9, 0.7, 0.7, 2.2, [0.05, 0.05, 0.05]]]))
const chinookShape = () => join(boxes([[0, 1, 0, 3.4, 3.2, 17, [0.1, 0.11, 0.075]], [0, 0.6, -9.2, 2.6, 2.2, 2.2, [0.05, 0.06, 0.06]], [0, 3.4, -7, 1.8, 2.2, 2.6, [0.1, 0.11, 0.075]], [0, 4, 8, 1.8, 4.2, 3.4, [0.1, 0.11, 0.075]], [1.9, 0, 2, 0.8, 1, 8, [0.08, 0.09, 0.06]], [-1.9, 0, 2, 0.8, 1, 8, [0.08, 0.09, 0.06]]]))
const blades = (long: number) => join(boxes([[0, 0, 0, long, 0.12, 0.6, [0.03, 0.03, 0.03]], [0, 0, 0, 0.6, 0.12, long, [0.03, 0.03, 0.03]]]))

interface Aircraft {
  group: THREE.Group
  rotors: { group: THREE.Object3D; isRear: boolean }[]
  shade: THREE.Mesh
  /** How wide its shadow is, and how high it flies, in metres. */
  wide: number
  up: number
}

interface Fight {
  sides: [THREE.Vector3, THREE.Vector3]
  /** Seconds. */
  until: number
  next: [number, number]
}

const between = (from: number, to: number) => from + Math.random() * (to - from)

/** What happens over the island: aircraft that come by, and people who shoot at each other. */
export class Action {
  readonly group = new THREE.Group()
  private readonly now = { value: 0 }
  private readonly made: { dispose(): void }[] = []
  private readonly patrol: Aircraft
  private readonly chinook: Aircraft
  private readonly shots: Ring
  private readonly puffs: Ring
  private readonly fights: Fight[] = []
  private readonly later: { at: number; run: () => void }[] = []
  private picture: LandPicture | null = null
  private tall = 0.03
  private nextFight = 0
  private strike: { until: number; next: number; rockets: number; at: THREE.Vector3 } | null = null
  private nextStrike = 5
  private readonly ahead = new THREE.Vector3()

  constructor(light: Light, private readonly ground: GroundModel, private readonly material: THREE.Material, ratio: { value: number }) {
    const uniforms = { ...light.uniforms, ...ground.uniforms, now: this.now, ratio }
    const see = { transparent: true, depthWrite: false, side: THREE.DoubleSide }
    const shade = new THREE.ShaderMaterial({ uniforms, vertexShader: shadeVertex, fragmentShader: shadeFragment, ...see, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 })
    const lamp = new THREE.ShaderMaterial({ uniforms, vertexShader: lampVertex, fragmentShader: lampFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    const flat = new THREE.PlaneGeometry(1, 1, 6, 6).rotateX(-Math.PI / 2)
    this.made.push(shade, lamp, flat)
    const aircraft = (shape: THREE.BufferGeometry, rotors: { at: [number, number, number]; long: number; isRear?: boolean }[], wide: number, up: number): Aircraft => {
      const group = new THREE.Group()
      const add = (own: THREE.BufferGeometry) => {
        const mesh = new THREE.Mesh(own, this.material)
        mesh.renderOrder = 2
        mesh.frustumCulled = false
        this.made.push(own)
        return mesh
      }
      const body = new THREE.Group()
      body.add(add(shape))
      const turning = rotors.map(({ at, long, isRear = false }) => {
        const rotor = new THREE.Group()
        const mesh = add(blades(long))
        if (isRear) mesh.rotation.z = Math.PI / 2
        rotor.add(mesh)
        rotor.position.set(...at)
        body.add(rotor)
        return { group: rotor, isRear }
      })
      const point = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, -0.4, 0], 3))
      const light = new THREE.Points(point, lamp)
      light.renderOrder = 6
      light.frustumCulled = false
      group.add(body, light)
      const below = new THREE.Mesh(flat, shade)
      below.renderOrder = 2.5
      below.frustumCulled = false
      this.made.push(point)
      this.group.add(group, below)
      return { group, rotors: turning, shade: below, wide, up }
    }
    this.patrol = aircraft(patrolShape(), [{ at: [0, 3.7, 0], long: 21 }, { at: [0.5, 4, 9.2], long: 4, isRear: true }], 30, PATROL_UP)
    this.chinook = aircraft(chinookShape(), [{ at: [0, 4.7, -7], long: 23 }, { at: [0, 6.3, 8], long: 23 }], 46, CHINOOK_UP)
    this.shots = new Ring(SHOTS, ['origin', 'goal'], new THREE.ShaderMaterial({ uniforms, vertexShader: shotVertex, fragmentShader: shotFragment, ...see, premultipliedAlpha: true }))
    this.puffs = new Ring(PUFFS, ['origin', 'kind'], new THREE.ShaderMaterial({ uniforms, vertexShader: puffVertex, fragmentShader: puffFragment, ...see, premultipliedAlpha: true }))
    this.puffs.mesh.renderOrder = 6
    this.shots.mesh.renderOrder = 7
    this.group.add(this.shots.mesh, this.puffs.mesh)
  }

  /** The game's own aircraft instead of the simple ones. */
  dress(patrol: Model | null, chinook: Model | null) {
    for (const [aircraft, model] of [[this.patrol, patrol], [this.chinook, chinook]] as const) {
      if (!model) continue
      aircraft.group.children[0].removeFromParent()
      aircraft.group.children.unshift(model.group)
      model.group.parent = aircraft.group
      aircraft.rotors = model.rotors
    }
  }

  /** Other land: whoever fought on the last one is gone. */
  settle(picture: LandPicture) {
    this.picture = picture
    this.fights.length = this.later.length = 0
    this.strike = null
    this.nextFight = this.now.value + 2.5
  }

  /** How high the land is, in units. */
  private heightAt(x: number, z: number) {
    const { picture } = this
    if (!picture) return 0
    const { heights, res } = picture
    const cell = (v: number) => Math.min(res - 1, Math.max(0, Math.round((v / EDGE + 0.5) * (res - 1))))
    return Math.abs(x) > EDGE / 2 || Math.abs(z) > EDGE / 2 ? 0 : Math.max(0, heights[cell(-z) * res + cell(x)]) * this.tall
  }

  private onLand(x: number, z: number, up: number) {
    return new THREE.Vector3(x, this.heightAt(x, z) + up, z)
  }

  update(time: number, seconds: number, tall: number, isStill: boolean) {
    this.now.value = time
    this.tall = tall
    this.fly(time, isStill ? 9 : seconds)
    if (isStill || !this.picture) return
    for (let i = this.later.length - 1; i >= 0; i--) if (this.later[i].at <= time) this.later.splice(i, 1)[0].run()
    this.fight(time)
    this.attack(time)
    this.shots.send()
    this.puffs.send()
  }

  // ---------- Aircraft ----------

  /** Where the patrol helicopter is: wide loops over the land that never repeat. */
  private patrolAt(time: number, out: THREE.Vector3) {
    return out.set(24 * Math.sin(time * 0.131 + 0.9) + 11 * Math.sin(time * 0.053 + 2.2), 0, 22 * Math.cos(time * 0.107 + 0.4) + 9 * Math.sin(time * 0.071))
  }

  private chinookAt(time: number, out: THREE.Vector3) {
    const round = Math.floor((time + 4) / EVERY)
    const part = (((time + 4) % EVERY) / PASS) * 2 - 1
    const turn = round * 2.4 + 0.5
    const aside = Math.sin(round * 7.7 + 1) * 17
    return out.set(Math.cos(turn) * part * REACH - Math.sin(turn) * aside, part, Math.sin(turn) * part * REACH + Math.cos(turn) * aside)
  }

  private fly(time: number, seconds: number) {
    const { patrol, chinook, ahead } = this
    const at = this.patrolAt(time, new THREE.Vector3())
    this.steer(patrol, time, seconds, at, (t) => this.patrolAt(t, ahead))
    const other = this.chinookAt(time, new THREE.Vector3())
    const part = other.y
    chinook.group.visible = chinook.shade.visible = part < 1
    if (part < 1) {
      this.steer(chinook, time, seconds, other, (t) => this.chinookAt(t, ahead))
      // Out of the haze and back into it.
      chinook.group.scale.multiplyScalar(Math.min(1, (1 - Math.abs(part)) * 12 + 0.01))
    }
    for (const { rotors } of [patrol, chinook]) for (const [i, { group, isRear }] of rotors.entries()) group.rotation[isRear ? 'x' : 'y'] = time * (isRear ? 31 : i ? -23 : 23)
  }

  private steer(aircraft: Aircraft, time: number, seconds: number, at: THREE.Vector3, where: (time: number) => THREE.Vector3) {
    const { group, shade, wide, up } = aircraft
    const { tall } = this
    // As large as they are, next to everything else on the map.
    group.scale.setScalar(tall)
    shade.scale.set(wide * tall, 1, wide * tall)
    const { x, z } = at
    const soon = where(time + 0.6)
    const [dx, dz] = [soon.x - x, soon.z - z]
    const late = where(time + 1.2)
    const [ex, ez] = [late.x - soon.x, late.z - soon.z]
    const turn = Math.atan2(dx * ez - dz * ex, dx * ex + dz * ez)
    // Over what is ahead too, and not down into every valley.
    let ground = this.heightAt(x, z)
    for (const far of [2, 5, 9]) {
      const long = Math.hypot(dx, dz) || 1
      ground = Math.max(ground, this.heightAt(x + (dx / long) * far, z + (dz / long) * far))
    }
    const { y } = group.position
    const wanted = ground + (up + Math.sin(time * 0.7) * 3) * tall
    group.position.set(x, y ? y + (wanted - y) * Math.min(1, seconds * 1.4) : wanted, z)
    group.rotation.set(-0.1, Math.atan2(-dx, -dz), THREE.MathUtils.clamp(-turn * 2.2, -0.5, 0.5), 'YXZ')
    const { value: toSun } = this.sun
    const drop = group.position.y - this.heightAt(x, z)
    const reach = Math.min(5, drop / Math.max(0.2, toSun.y))
    shade.position.set(x - toSun.x * reach, 0, z - toSun.z * reach)
  }

  private get sun() {
    return (this.shots.mesh.material.uniforms as Light['uniforms']).toSun
  }

  // ---------- Shooting ----------

  private shoot(from: THREE.Vector3, to: THREE.Vector3, kind: Shot, delay = 0) {
    const at = this.now.value + delay
    this.shots.add([from.x, from.y, from.z, at], [to.x, to.y, to.z, kind])
    if (kind !== Shot.Rocket) this.puff(from, Puff.Muzzle, kind === Shot.Heavy ? 0.09 : 0.16, 0.09, delay)
    const lands = delay + from.distanceTo(to) / (kind === Shot.Rocket ? ROCKET : BULLET)
    if (kind === Shot.Rocket) {
      for (let i = 1; i < 9; i++) this.puff(from.clone().lerp(to, i / 9), Puff.Trail, 0.1, 1.5, delay + (lands - delay) * (i / 9))
      this.puff(to, Puff.Blast, 0.8, 3, lands)
    } else if (Math.random() < 0.6) this.puff(to, Puff.Dust, 0.18, 0.7, lands)
  }

  private puff({ x, y, z }: THREE.Vector3, kind: Puff, size: number, lasts: number, delay = 0) {
    this.puffs.add([x, y, z, this.now.value + delay], [kind, size, Math.random(), lasts])
  }

  /** Two places on land that see each other. */
  private findPlace(): Fight['sides'] | null {
    for (let i = 0; i < 24; i++) {
      const [x, z, turn, far] = [between(-42, 42), between(-42, 42), between(0, Math.PI * 2), between(2.4, 5.5)]
      const a = this.onLand(x, z, 0.16)
      const b = this.onLand(x + Math.cos(turn) * far, z + Math.sin(turn) * far, 0.16)
      if (a.y < 0.2 || b.y < 0.2 || Math.abs(a.y - b.y) > far * 0.5) continue
      const isFree = [0.2, 0.35, 0.5, 0.65, 0.8].every((t) => this.heightAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) < a.y + (b.y - a.y) * t)
      if (isFree) return [a, b]
    }
    return null
  }

  private fight(time: number) {
    const { fights } = this
    if (fights.length < FIGHTS && time > this.nextFight) {
      this.nextFight = time + between(0.8, 3)
      const sides = this.findPlace()
      if (sides) fights.push({ sides, until: time + between(6, 15), next: [time, time + between(0.4, 1.2)] })
    }
    for (let i = fights.length - 1; i >= 0; i--) {
      const { sides, until, next } = fights[i]
      if (time > until) {
        // Now and then somebody ends it.
        if (Math.random() < 0.45) this.shoot(sides[0].clone().setY(sides[0].y + 0.1), sides[1], Shot.Rocket)
        fights.splice(i, 1)
        continue
      }
      for (const who of [0, 1] as const) {
        if (time < next[who]) continue
        const count = Math.random() < 0.3 ? 1 : Math.round(between(3, 7))
        next[who] = time + count * 0.1 + between(0.5, 2.2)
        for (let k = 0; k < count; k++) {
          const goal = sides[1 - who]
          this.shoot(sides[who], this.onLand(goal.x + between(-0.4, 0.4), goal.z + between(-0.4, 0.4), between(0.02, 0.3)), Shot.Bullet, k * 0.1)
        }
      }
    }
  }

  /** The helicopter shoots at somebody ahead of it, sometimes with rockets. */
  private attack(time: number) {
    const { position, rotation } = this.patrol.group
    if (!this.strike) {
      if (time < this.nextStrike) return
      const [far, turn] = [between(7, 10), rotation.y + between(-0.35, 0.35)]
      const at = this.onLand(position.x - Math.sin(turn) * far, position.z - Math.cos(turn) * far, 0.05)
      this.nextStrike = time + (at.y > 0.1 ? between(6, 12) : 0.7)
      if (at.y > 0.1) this.strike = { until: time + 1.7, next: time, rockets: Math.random() < 0.5 ? 4 : 0, at }
      return
    }
    const { strike } = this
    if (time > strike.until) {
      for (let i = 0; i < strike.rockets; i++) {
        this.later.push({ at: time + i * 0.28, run: () => this.shoot(position.clone().add(new THREE.Vector3(0, -0.02, 0)), this.onLand(strike.at.x + between(-1.2, 1.2), strike.at.z + between(-1.2, 1.2), 0.05), Shot.Rocket) })
      }
      this.strike = null
    } else if (time >= strike.next) {
      strike.next = time + 0.07
      this.shoot(position, this.onLand(strike.at.x + between(-0.7, 0.7), strike.at.z + between(-0.7, 0.7), 0.02), Shot.Heavy)
    }
  }

  dispose() {
    for (const x of [...this.made, this.shots, this.puffs]) x.dispose()
  }
}

/** Many short-lived things in one draw. The newest takes the place of the oldest. */
class Ring {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly lists: THREE.InstancedBufferAttribute[]
  private next = 0
  private isNew = false

  constructor(private readonly most: number, names: [string, string], material: THREE.ShaderMaterial) {
    const shape = new THREE.InstancedBufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)).setIndex([0, 1, 2, 0, 2, 3]) as THREE.InstancedBufferGeometry
    // Long over.
    this.lists = names.map(() => new THREE.InstancedBufferAttribute(new Float32Array(most * 4).fill(-1000), 4))
    names.forEach((name, i) => shape.setAttribute(name, this.lists[i]))
    shape.instanceCount = most
    this.mesh = new THREE.Mesh(shape, material)
    this.mesh.frustumCulled = false
  }

  add(...values: [number[], number[]]) {
    values.forEach((x, i) => this.lists[i].set(x, this.next * 4))
    this.next = (this.next + 1) % this.most
    this.isNew = true
  }

  send() {
    if (this.isNew) for (const x of this.lists) x.needsUpdate = true
    this.isNew = false
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
