import * as THREE from 'three'
import type { LandPicture } from '../../terrain/land-picture'
import { randomFrom } from '../../terrain/noise'
import { EDGE, type GroundModel, ON_LAND } from './ground'
import { LIT, type Light } from './light'

const FLOCKS = 3
const BIRDS = 11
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
  vec3 base = paint - glows * ${GLOWS}.0;
  vec3 color = base * (sun * max(dot(face, toSun), 0.0) + around * (0.7 + 0.3 * face.y));
  gl_FragColor = vec4(finish(mix(color, base * 2.4, glows * max(night, 0.04)), world), 1.0);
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
  gl_FragColor = vec4(finish(vec3(0.8, 0.87, 0.88) * (sun * 0.4 + around * 1.2), world), foam * 0.75);
}`
const beamVertex = 'varying vec2 at; varying vec3 world; void main() { at = uv; vec4 p = modelMatrix * vec4(position, 1.0); world = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }'
const beamFragment = 'uniform float night; varying vec2 at; varying vec3 world; void main() { float far = at.x; float across = 1.0 - abs(at.y - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * pow(across, 1.6) * pow(1.0 - far, 2.0) * night * 0.5, 1.0); }'

const birdVertex = /* glsl */ `
uniform vec4 flocks[${FLOCKS}]; uniform float time; attribute vec4 place; varying float lit; varying vec3 world;
void main() {
  vec4 flock = flocks[int(place.w)];
  float beat = sin(time * (7.0 + place.z * 2.0) + place.z * 40.0) * (0.35 + 0.65 * smoothstep(-0.2, 0.5, sin(time * 0.5 + place.z * 9.0)));
  vec3 at = vec3(position.x, abs(position.x) * beat * 0.75, position.z) * 0.62;
  at += vec3(place.x, sin(time * 0.9 + place.z * 30.0) * 0.35, abs(place.x) * 0.8 + place.y);
  float c = cos(flock.w); float s = sin(flock.w);
  world = flock.xyz + vec3(c * at.x + s * at.z, at.y, -s * at.x + c * at.z);
  lit = 0.6 + 0.4 * beat;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const birdFragment = `${LIT} varying float lit; varying vec3 world; void main() { gl_FragColor = vec4(finish(vec3(0.62, 0.64, 0.66) * (sun * 0.4 * lit + around), world), 1.0); }`

const siteVertex = /* glsl */ `${LIT}${ON_LAND}
attribute vec3 color; attribute vec4 site; uniform float now; varying vec3 paint; varying vec3 face; varying vec3 world; varying float beam;
void main() {
  float age = now - site.w;
  // Drops in and settles.
  float size = site.z * max(0.0, 1.0 - exp(-age * 6.0) * cos(age * 13.0)) * step(0.0, age);
  vec2 uv = onLand(vec3(site.x, 0.0, site.y));
  float isBeam = step(1.5, position.y);
  beam = isBeam * exp(-max(age, 0.0) * 1.7);
  vec3 shape = isBeam > 0.5 ? vec3(position.x, position.y * 6.0 - 9.0, position.z) * vec3(beam, 1.0, beam) : position * size;
  world = vec3(site.x, max(texture2D(heights, uv).r, 0.0) * tall, site.y) + shape;
  paint = color;
  face = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (isBeam > 0.5 && beam < 0.02 || age < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`
const siteFragment = thingFragment.replace('varying vec3 paint;', 'varying vec3 paint; varying float beam;').replace('gl_FragColor = ', 'if (beam > 0.0) { gl_FragColor = vec4(0.78, 0.92, 0.5, 1.0); return; }\n  gl_FragColor = ')

const roadVertex = /* glsl */ `${ON_LAND}
attribute vec2 born; uniform float now; varying float shown; varying vec3 world;
void main() {
  world = vec3(position.x, max(texture2D(heights, onLand(position)).r, 0.0) * tall + 0.14, position.z);
  // Drawn from one end to the other.
  shown = (now - born.x) * 1.1 - born.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const roadFragment = `${LIT} varying float shown; varying vec3 world; void main() { if (shown < 0.0) discard; float fresh = exp(-shown * 2.5); gl_FragColor = vec4(mix(finish(vec3(0.5, 0.45, 0.38) * (sun * 0.6 + around) + vec3(0.02), world), vec3(0.78, 0.92, 0.5), fresh), 1.0); }`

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

function join(parts: { shape: THREE.BufferGeometry; color: Rgb }[]) {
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
const boxes = (list: Box[]) => list.map(([x, y, z, wide, high, long, color]) => ({ shape: new THREE.BoxGeometry(wide, high, long).translate(x, y, z), color }))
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
function balloon() {
  const parts = [{ shape: new THREE.BoxGeometry(0.42, 0.32, 0.42) as THREE.BufferGeometry, color: [0.24, 0.14, 0.06] as Rgb }]
  for (let i = 0; i < 12; i++) {
    const outline = [[0.24, 0.75], [0.75, 1.45], [1.12, 2.2], [1.02, 2.95], [0.55, 3.5], [0.02, 3.68]].map(([x, y]) => new THREE.Vector2(x, y))
    const slice = new THREE.LatheGeometry(outline, 1, (i / 12) * Math.PI * 2, Math.PI / 6)
    parts.push({ shape: slice, color: i % 2 ? [0.62, 0.55, 0.42] : [0.5, 0.12, 0.05] })
  }
  parts.push({ shape: new THREE.BoxGeometry(0.1, 0.16, 0.1).translate(0, 0.5, 0), color: lamp(1, 0.5, 0.15) })
  return join(parts)
}
/** A few buildings, and above them the light they come down in. */
const site = () => join([...boxes([[-0.5, 0.42, 0.1, 0.72, 0.84, 1.1, [0.42, 0.41, 0.38]], [0.45, 0.28, -0.35, 0.8, 0.56, 0.62, [0.36, 0.2, 0.12]], [0.5, 0.2, 0.52, 0.66, 0.4, 0.6, [0.3, 0.34, 0.36]], [-0.5, 1.0, 0.1, 0.12, 0.5, 0.12, [0.45, 0.12, 0.06]], [-0.13, 0.5, 0.1, 0.03, 0.16, 0.8, lamp(1, 0.75, 0.4)], [0.45, 0.32, -0.03, 0.6, 0.12, 0.03, lamp(1, 0.75, 0.4)]]), ...boxes([[0, 2.6, 0, 0.16, 2, 0.16, [1, 1, 1]]])])

interface Boat {
  mesh: THREE.Mesh
  wake: THREE.Mesh
  /** Around the island once in this many seconds. Below zero the other way. */
  lap: number
  out: number
  start: number
}

/** Everything that moves around the island by itself, and what is put on it while a world is made. */
export class Life {
  readonly group = new THREE.Group()
  private readonly material: THREE.ShaderMaterial
  private readonly boats: Boat[]
  private readonly tower: THREE.Mesh
  private readonly beam: THREE.Mesh
  private readonly balloon: THREE.Mesh
  private readonly flocks = Array.from({ length: FLOCKS }, () => new THREE.Vector4())
  private readonly birds: THREE.Mesh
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
    const boat = (shape: THREE.BufferGeometry, wide: number, long: number, lap: number, out: number, start: number): Boat => {
      const wake = this.add(new THREE.PlaneGeometry(wide, long).rotateX(-Math.PI / 2).translate(0, 0.05, long * 0.42), wakeMaterial, 3)
      return { mesh: this.add(shape, this.material, 2), wake, lap, out, start }
    }
    this.boats = [boat(cargoShip(), 6.5, 17, 210, 5.5, 0.12), boat(tugBoat(), 2.4, 6, -120, 3.2, 0.5), boat(tugBoat(), 2.4, 6, 150, 9.5, 0.78)]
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
    this.balloon = this.add(balloon(), this.material, 2)

    const random = randomFrom(21)
    const bird = new THREE.InstancedBufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.35, 1, 0, 0.12, 0, 0, 0.25, 0, 0, -0.35, 0, 0, 0.25, -1, 0, 0.12], 3)) as THREE.InstancedBufferGeometry
    const places = new Float32Array(FLOCKS * BIRDS * 4)
    for (let i = 0; i < FLOCKS * BIRDS; i++) {
      const k = i % BIRDS
      places.set([(k % 2 ? 1 : -1) * Math.ceil(k / 2) * (0.85 + random() * 0.3), random() * 0.7, random(), Math.floor(i / BIRDS)], i * 4)
    }
    bird.setAttribute('place', new THREE.InstancedBufferAttribute(places, 4))
    bird.instanceCount = FLOCKS * BIRDS
    const birdMaterial = new THREE.ShaderMaterial({ uniforms: { ...light.uniforms, flocks: { value: this.flocks } }, vertexShader: birdVertex, fragmentShader: birdFragment, side: THREE.DoubleSide })
    this.made.push(birdMaterial)
    this.birds = this.add(bird, birdMaterial, 2)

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
    for (const [i, { x, z, isBig }] of pins.slice(0, SITES).entries()) this.spots.setXYZW(i, x * scale, -z * scale, isBig ? 1.5 : 0.75, birth(`${x} ${z}`, 0.07))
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
        const wide = 0.2 / (Math.hypot(dx, dz) || 1)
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
    const { free, shown, tower, beam, balloon, coast } = this
    const step = Math.min(1, seconds * 1.6)
    for (let i = 0; i < WAYS; i++) shown[i] += (free[i] - shown[i]) * step

    for (const { mesh, wake, lap, out, start } of this.boats) {
      const part = start + time / lap
      const far = this.reachAt(part) + out
      const next = part + 0.004 * Math.sign(lap)
      const ahead = this.reachAt(next) + out
      const [x, z] = [Math.cos(part * Math.PI * 2) * far, Math.sin(part * Math.PI * 2) * far]
      mesh.position.set(x, Math.sin(time * 1.1 + start * 9) * 0.05, z)
      mesh.rotation.set(Math.sin(time * 0.8 + start * 5) * 0.012, Math.atan2(x - Math.cos(next * Math.PI * 2) * ahead, z - Math.sin(next * Math.PI * 2) * ahead), Math.sin(time * 0.9 + start * 7) * 0.03, 'YXZ')
      wake.position.set(x, 0, z)
      wake.rotation.y = mesh.rotation.y
    }

    // Goes into the ground when the coast changes, and comes up again where the new one is.
    const isThere = !!coast && Math.abs(tower.position.x - coast.x) + Math.abs(tower.position.z - coast.z) < 0.01
    this.towerSize += ((isThere ? 1 : 0) - this.towerSize) * Math.min(1, seconds * (isThere ? 2.5 : 9))
    if (coast && !isThere && this.towerSize < 0.03) tower.position.set(coast.x, 0, coast.z)
    if (coast && isThere) tower.position.y = coast.height * tall - 0.1
    tower.scale.setScalar(Math.max(0.001, this.towerSize * 1.15))
    tower.visible = this.towerSize > 0.02
    beam.visible = tower.visible && this.light.uniforms.night.value > 0.02
    beam.position.copy(tower.position)
    beam.position.y += 2.38 * 1.15 * this.towerSize
    beam.rotation.y = time * 0.7
    beam.scale.setScalar(Math.max(0.001, this.towerSize))

    const drift = time * 0.021 + 2.4
    balloon.position.set(Math.cos(drift) * 38, 15.5 + Math.sin(time * 0.17) * 1.6, Math.sin(drift * 1.3) * 32)
    balloon.rotation.set(Math.sin(time * 0.5) * 0.03, time * 0.06, 0)
    balloon.scale.setScalar(1.15)

    for (let i = 0; i < FLOCKS; i++) {
      const way = time * (0.1 + i * 0.018) * (i === 1 ? -1 : 1) + i * 2.1
      const wide = 26 + i * 9 + Math.sin(time * 0.06 + i) * 7
      const x = Math.cos(way) * wide
      const z = Math.sin(way) * wide * 0.8
      // They look along the curve they fly.
      const [dx, dz] = [-Math.sin(way) * wide * (i === 1 ? -1 : 1), Math.cos(way) * wide * 0.8 * (i === 1 ? -1 : 1)]
      this.flocks[i].set(x, 11 + i * 3.5 + Math.sin(time * 0.2 + i * 3) * 2, z, Math.atan2(-dx, -dz))
    }
    this.birds.visible = this.light.uniforms.night.value < 0.75
  }

  dispose() {
    for (const x of this.made) x.dispose()
    this.sites.geometry.dispose()
    this.roads.geometry.dispose()
  }
}
