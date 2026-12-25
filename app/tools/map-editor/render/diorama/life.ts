import * as THREE from 'three'
import type { LandPicture } from '../../terrain/land-picture'
import { randomFrom } from '../../terrain/noise'
import { EDGE, type GroundModel, ON_LAND } from './ground'
import { LIT, type Light } from './light'
import type { Model } from './models'

/** Metres for one unit of each shape: everything here is as big as in the game. */
const SHIP = 22
const TUG = 16
const TOWER = 17
/** How high the lamp of the simple lighthouse is, in units of its own. */
const LAMP = 2.38
/** Width of a road (m). */
const ROAD = 13
/** How far out from where boats go the oil rigs stand, and on which sides. */
const RIGS = [[0.03, 11], [0.41, 14]]
/** Places shown at most while a world is made. */
const SITES = 256
/** Ways out from the middle, along which the boats keep clear of the land. */
const WAYS = 72
/** Shines by itself at night when a color is above this. */
const GLOWS = 2

const thingVertex = /* glsl */ `
attribute vec3 color; varying vec3 paint; varying vec3 face; varying vec3 world;
void main() {
  paint = color;
  vec4 place = modelMatrix * vec4(position, 1.0);
  world = place.xyz;
  face = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * place;
}`
const thingFragment = /* glsl */ `${LIT}
varying vec3 paint; varying vec3 face; varying vec3 world;
void main() {
  float glows = step(${GLOWS}.0, paint.r);
  // By day a lamp is a dark window.
  vec3 base = (paint - vec3(glows * ${GLOWS}.0, 0.0, 0.0)) * mix(0.55, mix(0.12, 1.0, night), glows);
  vec3 color = base * (sun * max(dot(face, toSun), 0.0) + around(face));
  gl_FragColor = vec4(finish(mix(color, base * 1.6, glows * max(night, 0.04)), world), 1.0);
}`
const wakeFragment = /* glsl */ `${LIT}
uniform sampler2D noise; varying vec2 at; varying vec3 world;
void main() {
  // Two lines that go apart, and churned water in between.
  float side = abs(at.x - 0.5) * 2.0;
  float back = 1.0 - at.y;
  float arms = smoothstep(0.16, 0.0, abs(side - 0.12 - back * 0.8)) * smoothstep(1.0, 0.25, back);
  float churn = smoothstep(0.2 + back * 0.12, 0.0, side) * smoothstep(1.0, 0.1, back);
  float broken = texture2D(noise, world.xz * 0.3).r * 0.7 + texture2D(noise, world.xz * 0.9).r * 0.5;
  float foam = clamp((arms * 0.55 + churn) * smoothstep(0.35, 0.75, broken) , 0.0, 1.0) * smoothstep(0.0, 0.03, back);
  gl_FragColor = vec4(finish(vec3(0.6, 0.66, 0.7) * (sun * 0.3 + sky * 0.9), world), foam * 0.6);
}`
const beamVertex = 'varying vec2 at; varying vec3 world; void main() { at = uv; vec4 p = modelMatrix * vec4(position, 1.0); world = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }'
const beamFragment = 'uniform float night; varying vec2 at; varying vec3 world; void main() { float far = at.x; float across = 1.0 - abs(at.y - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * pow(across, 1.6) * pow(1.0 - far, 2.0) * night * 0.5, 1.0); }'

const siteVertex = /* glsl */ `${LIT}${ON_LAND}
attribute vec3 color; attribute vec4 site; uniform float now; varying vec3 paint; varying vec3 face; varying vec3 world; varying float beam;
void main() {
  float age = now - site.w;
  // Drops in and settles.
  float size = site.z * tall * max(0.0, 1.0 - exp(-age * 6.0) * cos(age * 13.0)) * step(0.0, age);
  vec2 uv = onLand(vec3(site.x, 0.0, site.y));
  float isBeam = step(1.5, position.y);
  beam = isBeam * exp(-max(age, 0.0) * 1.7);
  vec3 shape = isBeam > 0.5 ? vec3(position.x, position.y * 5.0 - 7.5, position.z) * vec3(beam, 1.0, beam) : position * size;
  world = vec3(site.x, max(texture2D(heights, uv).r, 0.0) * tall, site.y) + shape;
  paint = color;
  face = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (isBeam > 0.5 && beam < 0.02 || age < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`
const siteFragment = thingFragment.replace('varying vec3 paint;', 'varying vec3 paint; varying float beam;').replace('gl_FragColor = ', 'if (beam > 0.0) { gl_FragColor = vec4(0.68, 0.8, 0.45, 1.0); return; }\n  gl_FragColor = ')

const roadVertex = /* glsl */ `${ON_LAND}
attribute vec2 born; uniform float now; varying float shown; varying vec3 world;
void main() {
  world = vec3(position.x, max(texture2D(heights, onLand(position)).r, 0.0) * tall + 0.05, position.z);
  // Drawn from one end to the other.
  shown = (now - born.x) * 1.1 - born.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const roadFragment = `${LIT} varying float shown; varying vec3 world; void main() { if (shown < 0.0) discard; float fresh = exp(-shown * 2.5); gl_FragColor = vec4(mix(finish(vec3(0.115, 0.112, 0.105) * (sun * max(toSun.y, 0.0) + sky), world), vec3(0.68, 0.8, 0.45), fresh), 1.0); }`

/** Something put on the model while a world is being made. */
export interface Pin {
  x: number
  z: number
  isBig: boolean
}

type Rgb = [number, number, number]
const lamp = (r: number, g: number, b: number): Rgb => [r + GLOWS, g, b]
/** Middle, size and color. */
type Box = [x: number, y: number, z: number, wide: number, high: number, long: number, color: Rgb]

export function join(parts: { shape: THREE.BufferGeometry; color: Rgb }[]) {
  const at: number[] = []
  const face: number[] = []
  const color: number[] = []
  for (const { shape, color: paint } of parts) {
    const flat = shape.index ? shape.toNonIndexed() : shape
    at.push(...flat.getAttribute('position').array)
    face.push(...flat.getAttribute('normal').array)
    for (let i = 0; i < flat.getAttribute('position').count; i++) color.push(...paint)
    shape.dispose()
    if (flat !== shape) flat.dispose()
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(face, 3)).setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
}
export const boxes = (list: Box[]) => list.map(([x, y, z, wide, high, long, color]) => ({ shape: new THREE.BoxGeometry(wide, high, long).translate(x, y, z), color }))
const round = (low: number, top: number, high: number, y: number, color: Rgb) => ({ shape: new THREE.CylinderGeometry(top, low, high, 12).translate(0, y, 0), color })

function cargoShip() {
  const list: Box[] = [
    [0, 0.12, 0.15, 0.94, 0.5, 5.0, [0.32, 0.05, 0.035]], [0, 0.44, 0.15, 1.0, 0.18, 5.2, [0.05, 0.055, 0.06]], [0, 0.44, -2.75, 0.6, 0.24, 0.7, [0.05, 0.055, 0.06]],
    [0, 0.12, -2.6, 0.5, 0.5, 0.6, [0.32, 0.05, 0.035]], [0, 0.95, 2.05, 0.84, 0.95, 0.7, [0.62, 0.62, 0.58]], [0, 1.34, 1.67, 0.86, 0.14, 0.1, lamp(0.9, 0.72, 0.4)], [0, 1.6, 2.2, 0.24, 0.5, 0.24, [0.3, 0.05, 0.03]],
  ]
  const paints: Rgb[] = [[0.42, 0.09, 0.05], [0.07, 0.2, 0.32], [0.45, 0.3, 0.07], [0.12, 0.26, 0.14], [0.4, 0.4, 0.38]]
  const random = randomFrom(3)
  for (let row = 0; row < 5; row++) for (let side = -1; side <= 1; side++) {
    const high = 1 + Math.floor(random() * 3)
    for (let k = 0; k < high; k++) list.push([side * 0.3, 0.64 + k * 0.23, -2.05 + row * 0.7, 0.27, 0.21, 0.62, paints[Math.floor(random() * 5)]])
  }
  return join(boxes(list))
}
const tugBoat = () => join(boxes([[0, 0.1, 0, 0.42, 0.3, 1.1, [0.08, 0.16, 0.2]], [0, 0.1, -0.62, 0.26, 0.26, 0.24, [0.08, 0.16, 0.2]], [0, 0.4, 0.08, 0.3, 0.34, 0.42, [0.62, 0.6, 0.55]], [0, 0.46, -0.14, 0.26, 0.1, 0.03, lamp(1, 0.75, 0.4)], [0, 0.72, 0.18, 0.05, 0.4, 0.05, [0.4, 0.1, 0.06]]]))
const lighthouse = () => join([round(0.62, 0.55, 0.3, 0.1, [0.3, 0.29, 0.27]), round(0.36, 0.3, 0.8, 0.6, [0.66, 0.64, 0.6]), round(0.3, 0.25, 0.6, 1.3, [0.5, 0.09, 0.05]), round(0.25, 0.21, 0.6, 1.9, [0.66, 0.64, 0.6]), round(0.3, 0.3, 0.07, 2.22, [0.1, 0.1, 0.1]), round(0.16, 0.16, 0.26, 2.38, lamp(1, 0.85, 0.55)), round(0.24, 0.02, 0.22, 2.62, [0.5, 0.09, 0.05])])
/** In metres: a platform on four legs with a tower, a crane and a place to land on. */
const oilRig = () => join(boxes([
  ...[-1, 1].flatMap((x) => [-1, 1].map((z): Box => [x * 17, 4, z * 17, 6, 34, 6, [0.24, 0.1, 0.05]])),
  [0, 21, 0, 50, 5, 46, [0.2, 0.17, 0.14]], [0, 30, 0, 44, 2, 40, [0.27, 0.12, 0.06]], [-12, 28, -8, 16, 11, 22, [0.34, 0.31, 0.27]], [13, 27, 10, 14, 9, 14, [0.3, 0.14, 0.07]],
  [-12, 40, -8, 14, 8, 14, [0.38, 0.36, 0.32]], [8, 52, -8, 5, 44, 5, [0.3, 0.11, 0.05]], [8, 45, -8, 10, 26, 10, [0.22, 0.1, 0.06]], [20, 44, 14, 3, 26, 3, [0.4, 0.27, 0.07]], [8, 56, 22, 28, 2, 2.5, [0.4, 0.27, 0.07]],
  [-26, 33, 20, 20, 1.5, 20, [0.18, 0.18, 0.17]], [-12, 35, 3.2, 12, 2, 0.6, lamp(1, 0.72, 0.4)], [13, 28, 17.2, 10, 2, 0.6, lamp(1, 0.72, 0.4)], [8, 75, -8, 2, 2, 2, lamp(1, 0.2, 0.1)],
]))
/** A few buildings, and above them the light they come down in. */
const site = () => join([...boxes([[-0.5, 0.42, 0.1, 0.72, 0.84, 1.1, [0.3, 0.28, 0.25]], [0.45, 0.28, -0.35, 0.8, 0.56, 0.62, [0.24, 0.13, 0.08]], [0.5, 0.2, 0.52, 0.66, 0.4, 0.6, [0.21, 0.22, 0.22]], [-0.5, 1.0, 0.1, 0.12, 0.5, 0.12, [0.45, 0.12, 0.06]], [-0.13, 0.5, 0.1, 0.03, 0.16, 0.8, lamp(1, 0.75, 0.4)], [0.45, 0.32, -0.03, 0.6, 0.12, 0.03, lamp(1, 0.75, 0.4)]]), ...boxes([[0, 2.6, 0, 0.16, 2, 0.16, [1, 1, 1]]])])

interface Boat {
  mesh: THREE.Object3D
  wake: THREE.Mesh
  metres: number
  /** Around the island once in this many seconds. Below zero the other way. */
  lap: number
  out: number
  start: number
}

/** Everything that moves around the island by itself, and what is put on it while a world is made. */
export class Life {
  readonly group = new THREE.Group()
  readonly material: THREE.ShaderMaterial
  private readonly boats: Boat[]
  private tower: THREE.Object3D
  /** Metres for one unit of it, and where its lamp is. */
  private towerMetres = TOWER
  private lamp = LAMP
  private readonly beam: THREE.Mesh
  private readonly rigs: THREE.Object3D[]
  private readonly made: { dispose(): void }[] = []
  private readonly now = { value: 0 }
  private readonly spots = new THREE.InstancedBufferAttribute(new Float32Array(SITES * 4), 4)
  private readonly sites: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly roads: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  /** How far out the sea is free in each direction, and how far it was on screen. */
  private readonly free = new Float32Array(WAYS).fill(48)
  private readonly shown = new Float32Array(WAYS).fill(48)
  private coast: { x: number; z: number; height: number } | null = null
  private towerSize = 0
  /** When each thing was put there first (seconds). */
  private readonly births = new Map<string, number>()

  constructor(private readonly light: Light, private readonly ground: GroundModel) {
    this.material = new THREE.ShaderMaterial({ uniforms: light.uniforms, vertexShader: thingVertex, fragmentShader: thingFragment, side: THREE.DoubleSide })
    const wakeMaterial = new THREE.ShaderMaterial({ uniforms: { ...light.uniforms, noise: ground.uniforms.noise }, vertexShader: beamVertex, fragmentShader: wakeFragment, transparent: true, depthWrite: false })
    this.made.push(this.material, wakeMaterial)
    const boat = (shape: THREE.BufferGeometry, wide: number, long: number, metres: number, lap: number, out: number, start: number): Boat => {
      const wake = this.add(new THREE.PlaneGeometry(wide, long).rotateX(-Math.PI / 2).translate(0, 0.05, long * 0.42), wakeMaterial, 3)
      return { mesh: this.add(shape, this.material, 2), wake, metres, lap, out, start }
    }
    this.boats = [boat(cargoShip(), 6.5, 17, SHIP, 900, 4.5, 0.12), boat(tugBoat(), 2.4, 7, TUG, -700, 2.6, 0.5), boat(tugBoat(), 2.4, 7, TUG, 800, 7, 0.78)]
    this.tower = this.add(lighthouse(), this.material, 2)
    // Two flat beams opposite each other, seen from any side.
    const flat = (turn: number) => new THREE.PlaneGeometry(24, 3.4).translate(12, 0, 0).rotateX(turn)
    const rays = [flat(0), flat(Math.PI / 2)]
    const beam = new THREE.BufferGeometry()
    for (const name of ['position', 'uv']) beam.setAttribute(name, new THREE.Float32BufferAttribute(rays.flatMap((x) => [...x.toNonIndexed().getAttribute(name).array]), name === 'uv' ? 2 : 3))
    // Narrow at the lamp.
    const corners = beam.getAttribute('position')
    for (let i = 0; i < corners.count; i++) if (corners.getX(i) < 1) corners.setXYZ(i, corners.getX(i), corners.getY(i) * 0.06, corners.getZ(i) * 0.06)
    const beamMaterial = new THREE.ShaderMaterial({ uniforms: light.uniforms, vertexShader: beamVertex, fragmentShader: beamFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    this.made.push(beamMaterial)
    this.beam = this.add(beam, beamMaterial, 5)
    const rig = oilRig()
    this.rigs = RIGS.map(() => this.add(rig, this.material, 2))

    const uniforms = { ...light.uniforms, ...ground.uniforms, now: this.now }
    this.sites = new THREE.Mesh(new THREE.InstancedBufferGeometry(), new THREE.ShaderMaterial({ uniforms, vertexShader: siteVertex, fragmentShader: siteFragment }))
    const { attributes } = site()
    for (const [name, value] of Object.entries(attributes)) this.sites.geometry.setAttribute(name, value)
    // One for all of them from the start: the graphics library never draws more than there were the first time.
    this.sites.geometry.setAttribute('site', this.spots)
    this.roads = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms, vertexShader: roadVertex, fragmentShader: roadFragment, side: THREE.DoubleSide }))
    for (const x of [this.sites, this.roads]) {
      x.visible = x.frustumCulled = false
      x.renderOrder = 2
      this.group.add(x)
      this.made.push(x.material)
    }
  }

  private add(shape: THREE.BufferGeometry, material: THREE.Material, order: number) {
    const mesh = new THREE.Mesh(shape, material)
    mesh.renderOrder = order
    mesh.frustumCulled = false
    this.group.add(mesh)
    this.made.push(shape)
    return mesh
  }

  /** The game's own ships, rigs and lighthouse instead of the simple ones. */
  dress({ ship, tug, rigs, tower }: { ship: Model | null; tug: Model | null; rigs: (Model | null)[]; tower: Model | null }) {
    const swap = (old: THREE.Object3D, model: THREE.Object3D) => {
      model.position.copy(old.position)
      old.removeFromParent()
      this.group.add(model)
      return model
    }
    for (const [i, model] of [ship, tug].entries()) {
      if (!model) continue
      const { boats } = this
      Object.assign(boats[i], { mesh: swap(boats[i].mesh, model.group), metres: 1 })
      // The second tug is the same one once more.
      if (i) Object.assign(boats[2], { mesh: swap(boats[2].mesh, model.group.clone()), metres: 1 })
    }
    rigs.forEach((x, i) => x && (this.rigs[i] = swap(this.rigs[i], x.group)))
    if (!tower) return
    const { min, max } = tower.box
    const held = new THREE.Group()
    tower.group.position.set(-(min.x + max.x) / 2, 0, -(min.z + max.z) / 2)
    held.add(tower.group)
    this.tower = swap(this.tower, held)
    this.towerMetres = 1
    this.lamp = max.y * 0.86
  }

  /** Finds where boats can go, and a cape for the lighthouse. */
  settle({ heights, res }: LandPicture) {
    const at = (x: number, z: number) => heights[Math.min(res - 1, Math.max(0, Math.round((0.5 - z / EDGE) * (res - 1)))) * res + Math.min(res - 1, Math.max(0, Math.round((x / EDGE + 0.5) * (res - 1))))]
    const reach = new Float32Array(WAYS)
    for (let i = 0; i < WAYS; i++) {
      const [x, z] = [Math.cos((i / WAYS) * Math.PI * 2), Math.sin((i / WAYS) * Math.PI * 2)]
      let far = 58
      while (far > 22 && at(x * far, z * far) < -7) far -= 0.8
      reach[i] = far
    }
    for (let i = 0; i < WAYS; i++) {
      // Around capes in a wide curve.
      let most = 0
      for (let k = -7; k <= 7; k++) most = Math.max(most, reach[(i + k + WAYS) % WAYS] * Math.cos(k * 0.05))
      this.free[i] = most
    }
    const random = randomFrom(9)
    let best = 0
    this.coast = null
    for (let i = 0; i < 900; i++) {
      const [x, z] = [(random() - 0.5) * 92, (random() - 0.5) * 92]
      const height = at(x, z)
      if (height < 1.5 || height > 16) continue
      let water = 0
      for (let k = 0; k < 16; k++) for (const far of [2.2, 5]) if (at(x + Math.cos(k * 0.3927) * far, z + Math.sin(k * 0.3927) * far) < -1) water++
      if (water > best) {
        best = water
        this.coast = { x, z, height }
      }
    }
  }

  /** The lighthouse at once where it belongs. */
  hurry() {
    const { coast, tower } = this
    if (coast) tower.position.set(coast.x, 0, coast.z)
    this.towerSize = coast ? 1 : 0
  }

  /** Roads and places, as they come into being. */
  mark(lines: Float32Array[], pins: Pin[], size: number) {
    const now = this.now.value
    const { births, sites, roads } = this
    if (!lines.length && !pins.length) births.clear()
    const scale = EDGE / size
    /** What comes at once appears one after the other. */
    let late = 0
    const birth = (key: string, gap: number) => {
      if (!births.has(key)) births.set(key, now + gap * late++)
      return births.get(key)!
    }
    sites.visible = pins.length > 0
    sites.geometry.instanceCount = Math.min(SITES, pins.length)
    for (const [i, { x, z, isBig }] of pins.slice(0, SITES).entries()) this.spots.setXYZW(i, x * scale, -z * scale, isBig ? 44 : 22, birth(`${x} ${z}`, 0.07))
    this.spots.needsUpdate = true
    late = 0
    roads.visible = lines.length > 0
    roads.geometry.dispose()
    if (!lines.length) return
    const at: number[] = []
    const born: number[] = []
    const index: number[] = []
    for (const line of lines) {
      const count = line.length / 3
      const start = birth(`${line[0]} ${line[2]} ${line[line.length - 3]} ${line[line.length - 1]}`, 0.12)
      for (let i = 0; i < count; i++) {
        const [a, b] = [Math.max(0, i - 1) * 3, Math.min(count - 1, i + 1) * 3]
        const [dx, dz] = [line[b] - line[a], line[b + 2] - line[a + 2]]
        const wide = (ROAD * scale) / 2 / (Math.hypot(dx, dz) || 1)
        const [x, z] = [line[i * 3] * scale, -line[i * 3 + 2] * scale]
        at.push(x + dz * wide, 0, z + dx * wide, x - dz * wide, 0, z - dx * wide)
        born.push(start, i / count, start, i / count)
        const k = at.length / 3 - 4
        if (i) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
      }
    }
    roads.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('born', new THREE.Float32BufferAttribute(born, 2)).setIndex(index)
  }

  private reachAt(part: number) {
    const at = (((part % 1) + 1) % 1) * WAYS
    const i = Math.floor(at)
    return this.shown[i % WAYS] + (this.shown[(i + 1) % WAYS] - this.shown[i % WAYS]) * (at - i)
  }

  update(time: number, seconds: number, tall: number) {
    this.now.value = time
    const { free, shown, tower, beam, coast } = this
    const step = Math.min(1, seconds * 1.6)
    for (let i = 0; i < WAYS; i++) shown[i] += (free[i] - shown[i]) * step

    for (const { mesh, wake, metres, lap, out, start } of this.boats) {
      const part = start + time / lap
      const far = this.reachAt(part) + out
      const next = part + 0.004 * Math.sign(lap)
      const ahead = this.reachAt(next) + out
      const [x, z] = [Math.cos(part * Math.PI * 2) * far, Math.sin(part * Math.PI * 2) * far]
      mesh.position.set(x, 0, z)
      mesh.scale.setScalar(metres * tall)
      wake.scale.copy(mesh.scale)
      mesh.rotation.set(Math.sin(time * 0.8 + start * 5) * 0.012, Math.atan2(x - Math.cos(next * Math.PI * 2) * ahead, z - Math.sin(next * Math.PI * 2) * ahead), Math.sin(time * 0.9 + start * 7) * 0.03, 'YXZ')
      wake.position.set(x, 0, z)
      wake.rotation.y = mesh.rotation.y
    }

    // Goes into the ground when the coast changes, and comes up again where the new one is.
    const isThere = !!coast && Math.abs(tower.position.x - coast.x) + Math.abs(tower.position.z - coast.z) < 0.01
    this.towerSize += ((isThere ? 1 : 0) - this.towerSize) * Math.min(1, seconds * (isThere ? 2.5 : 9))
    if (coast && !isThere && this.towerSize < 0.03) tower.position.set(coast.x, 0, coast.z)
    if (coast && isThere) tower.position.y = (coast.height - 2) * tall
    tower.scale.setScalar(Math.max(0.001, this.towerSize * this.towerMetres * tall))
    tower.visible = this.towerSize > 0.02
    beam.visible = tower.visible && this.light.uniforms.night.value > 0.02
    beam.position.copy(tower.position)
    beam.position.y += this.lamp * this.towerMetres * tall * this.towerSize
    beam.rotation.y = time * 0.7
    beam.scale.setScalar(Math.max(0.001, this.towerSize * 0.6))

    for (const [i, [part, out]] of RIGS.entries()) {
      const far = this.reachAt(part) + out
      const rig = this.rigs[i]
      rig.position.set(Math.cos(part * Math.PI * 2) * far, 0, Math.sin(part * Math.PI * 2) * far)
      rig.rotation.y = part * 9
      rig.scale.setScalar(tall)
    }
  }

  dispose() {
    for (const x of this.made) x.dispose()
    this.sites.geometry.dispose()
    this.roads.geometry.dispose()
  }
}
