import * as THREE from 'three'
import { B } from '../../model/layers'
import type { LandPicture } from '../../terrain/land-picture'
import { randomFrom } from '../../terrain/noise'
import { EDGE, type GroundModel, ON_LAND } from './ground'
import { LIT, type Light } from './light'
import { CARDS, type Cards, ICE_KIND } from './cards'

/** Places for trees along each side of the map. Most of them stay empty. */
const ROW = 256
const PLACES = ROW * ROW
/** Room a tree has in a forest (m). */
const ROOM = 10.5
/** How long it takes until the trees of other land are there (seconds). */
const GROWS = 1.1
const VILLAGES = 24
const LAMPS = 10

/** How many of the places have a tree in a forest and out in the open, in each biome, and how many have a rock. */
const WOODS: Record<number, [forest: number, open: number, rocks: number]> = {
  [B.Arid]: [0.35, 0.012, 0.028],
  [B.Temperate]: [1, 0.03, 0.007],
  [B.Tundra]: [0.8, 0.035, 0.012],
  [B.Arctic]: [0.75, 0.014, 0.009],
  [B.Jungle]: [1, 0.12, 0.006],
}
/** Icebergs off the coast of the snow. */
const ICE = 0.0035

const grownVertex = /* glsl */ `
attribute vec4 place; attribute vec4 kind; uniform float since; uniform float isWide;
/** From what stood here before to what does now, from the middle of the map outwards. */
float grown() { return mix(kind.x, kind.y, smoothstep(0.0, 1.0, (since - isWide * length(place.xy - 0.5) * 1.3) / ${GROWS})); }`

const treeVertex = /* glsl */ `${LIT}${ON_LAND}${grownVertex}
varying vec3 color; varying vec3 world; varying vec3 branch;
void main() {
  float size = grown();
  float height = texture2D(heights, place.xy).r;
  size *= step(0.8, height);
  float biome = kind.z;
  // Slim in the cold, round and wide where it is wet and warm.
  float isRound = biome == ${B.Jungle}.0 ? 1.0 : biome == ${B.Arid}.0 ? 0.8 : step(0.62, fract(place.w * 7.31)) * (biome == ${B.Arctic}.0 ? 0.0 : 1.0);
  float metres = mix(9.0, 21.0, fract(place.w * 13.7)) * mix(1.0, 0.7, isRound) * (biome == ${B.Jungle}.0 ? 1.35 : biome == ${B.Arid}.0 ? 0.6 : 1.0);
  float wide = mix(position.y > 0.9 ? 0.0 : (1.0 - position.y) * 0.27, uv.x, isRound);
  float turn = place.w * 40.0;
  branch = vec3(position.xz * 2.2, position.y) + place.w * 9.0;
  vec3 shape = vec3(position.xz * wide, position.y).xzy;
  shape.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * shape.xz;
  shape.x += sin(time * 1.3 + place.x * 60.0) * shape.y * 0.02;
  shape *= metres * tall * size;
  world = vec3((place.x - 0.5) * ${EDGE}.0, height * tall, (0.5 - place.y) * ${EDGE}.0) + shape;
  vec3 face = normalize(vec3(shape.x, metres * tall * (position.y - 0.25) * 0.5, shape.z) + 1e-5);
  float own = fract(place.w * 3.17);
  vec3 leaf = biome == ${B.Jungle}.0 ? mix(vec3(0.022, 0.04, 0.013), vec3(0.052, 0.066, 0.02), own)
    : biome == ${B.Arid}.0 ? mix(vec3(0.085, 0.085, 0.036), vec3(0.14, 0.125, 0.06), own)
    : biome == ${B.Tundra}.0 ? mix(vec3(0.05, 0.055, 0.022), vec3(0.15, 0.088, 0.024), own * isRound + 0.12)
    : biome == ${B.Arctic}.0 ? mix(vec3(0.045, 0.058, 0.05), vec3(0.4, 0.43, 0.46), smoothstep(0.3, 0.95, position.y + own * 0.35 - 0.1))
    : mix(vec3(0.036, 0.046, 0.014), vec3(0.078, 0.082, 0.02), own * mix(0.35, 1.0, isRound));
  float lit = size > 0.02 ? sunAt(world) : 1.0;
  color = leaf * (sun * max(dot(face, toSun) * 0.7 + 0.2, 0.0) * lit + around(face) * (0.4 + 0.6 * position.y));
  gl_Position = size < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const treeFragment = /* glsl */ `${LIT}
uniform sampler2D noise; varying vec3 color; varying vec3 world; varying vec3 branch;
void main() {
  // Branches with dark gaps between them.
  float leaves = texture2D(noise, vec2(branch.x + branch.z * 0.3, branch.y + branch.z * 1.9) * 0.16).r;
  gl_FragColor = vec4(finish(color * smoothstep(0.3, 0.62, leaves) * 1.5, world), 1.0);
}`

/** What a tree takes of the light on the ground next to it. */
const shadeVertex = /* glsl */ `${LIT}${ON_LAND}${grownVertex}
varying vec2 at; varying float dark;
void main() {
  at = position.xy;
  float size = grown() * step(0.8, texture2D(heights, place.xy).r);
  vec2 way = normalize(toSun.xz);
  float reach = min(length(toSun.xz) / toSun.y, 2.6) * 7.5;
  vec2 by = (-way * (position.y * (reach * 0.5 + 3.5) + reach * 0.5) + vec2(-way.y, way.x) * position.x * 4.2) * tall * size;
  vec3 world = vec3((place.x - 0.5) * ${EDGE}.0 + by.x, 0.0, (0.5 - place.y) * ${EDGE}.0 + by.y);
  world.y = max(texture2D(heights, onLand(world)).r, 0.0) * tall + 0.03;
  dark = size * (1.0 - night) * 0.4;
  gl_Position = dark < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const shadeFragment = 'varying vec2 at; varying float dark; void main() { gl_FragColor = vec4(0.02, 0.025, 0.035, dark * smoothstep(1.0, 0.35, length(at))); }'

const rockVertex = /* glsl */ `${LIT}${ON_LAND}${grownVertex}
varying vec3 paint; varying vec3 world;
void main() {
  float height = texture2D(heights, place.xy).r;
  float isIce = step(${B.Arctic}.0 + 1.5, kind.z);
  float size = grown() * mix(step(0.8, height), step(height, -4.0), isIce);
  vec3 ground = pow(texture2D(colors, place.xy).rgb, vec3(2.2));
  float own = fract(place.w * 11.3);
  paint = mix(mix(vec3(0.13, 0.122, 0.112), ground * 1.15, kind.z == ${B.Arid}.0 ? 0.85 : 0.35), vec3(0.52, 0.62, 0.68), isIce);
  float turn = place.w * 50.0;
  vec3 shape = position * vec3(1.0, mix(0.35, 0.85, fract(place.w * 5.7)) * mix(1.0, 0.7, isIce), mix(0.5, 1.0, own));
  shape.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * shape.xz;
  shape *= mix(mix(5.0, 17.0, own * own), mix(14.0, 60.0, own * own), isIce) * tall * size;
  world = vec3((place.x - 0.5) * ${EDGE}.0, max(height, 0.0) * tall, (0.5 - place.y) * ${EDGE}.0) + shape;
  gl_Position = size < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const rockFragment = /* glsl */ `${LIT}${ON_LAND}
varying vec3 paint; varying vec3 world;
void main() {
  vec3 face = normalize(cross(dFdx(world), dFdy(world)));
  if (dot(face, cameraPosition - world) < 0.0) face = -face;
  gl_FragColor = vec4(finish(paint * (sun * max(dot(face, toSun), 0.0) * sunAt(world) + around(face) * 0.85), world), 1.0);
}`

const lampVertex = /* glsl */ `
uniform sampler2D heights; uniform float tall; uniform float night; uniform float time; uniform float ratio; varying float bright;
void main() {
  vec2 uv = position.xy;
  float height = texture2D(heights, uv).r;
  float slope = abs(texture2D(heights, uv + vec2(0.006, 0.0)).r - height) + abs(texture2D(heights, uv + vec2(0.0, 0.006)).r - height);
  // People switch them on one after the other.
  bright = smoothstep(position.z, position.z + 0.12, night * 1.12) * step(1.4, height) * step(height, 60.0) * step(slope, 9.0) * (0.85 + 0.15 * sin(time * (2.0 + position.z * 5.0) + position.z * 90.0));
  gl_Position = bright < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4((uv.x - 0.5) * ${EDGE}.0, (height + 5.0) * tall, (0.5 - uv.y) * ${EDGE}.0, 1.0);
  gl_PointSize = (2.5 + position.z * 2.5) * ratio;
}`
const lampFragment = 'varying float bright; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float glow = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(vec3(1.0, 0.66, 0.34) * (glow * glow * 0.6 + smoothstep(0.42, 0.2, r)) * bright * 0.85, 1.0); }'

/** The game's own trees and rocks, as pictures that always face the camera. */
const cardVertex = /* glsl */ `${LIT}${ON_LAND}${grownVertex}${CARDS}
varying vec3 world; varying vec3 aside; varying vec3 over; varying vec3 front; varying float lit; varying float rise; varying vec3 tint;
void main() {
  float height = texture2D(heights, place.xy).r;
  float isIce = isRock * step(${ICE_KIND}.0 - 0.5, kind.z);
  float size = grown() * mix(step(0.8, height), step(height, -4.0), isIce);
  vec2 list = lists[int(kind.z + isRock * 5.0 + 0.5)];
  vec4 look = looks[int(list.x + floor(fract(place.w * 7.31) * list.y))];
  float metres = mix(0.8, 1.2, fract(place.w * 13.7)) * mix(1.0, 0.55, isIce) * tall * size;
  world = vec3((place.x - 0.5) * ${EDGE}.0, max(height, 0.0) * tall + look.z * metres, (0.5 - place.y) * ${EDGE}.0);
  vec3 to = normalize(cameraPosition - world);
  aside = normalize(vec3(to.z, 0.0, -to.x));
  over = cross(to, aside);
  front = vec3(-aside.z, 0.0, aside.x);
  pick(look.w, asin(clamp(to.y, 0.0, 1.0)), position.xy * 0.5 + 0.5);
  lit = size > 0.02 ? sunAt(world) : 1.0;
  // Rocks of the desert are white, and take on the color of the ground.
  tint = isRock > 0.5 ? kind.z < 0.5 ? pow(texture2D(colors, place.xy).rgb, vec3(2.2)) * 1.5 : vec3(1.0) : vec3(0.55);
  // Half of them the other way around.
  float side = fract(place.w * 23.1) < 0.5 ? -1.0 : 1.0;
  world += (aside * position.x * side * look.x + over * position.y * look.y) * metres;
  aside *= side;
  rise = position.y * 0.5 + 0.5;
  gl_Position = size < 0.02 || look.x <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
}`.replace('void main() {', 'uniform float isRock;\nvoid main() {')
const cardFragment = /* glsl */ `${LIT}
uniform sampler2D paints; uniform sampler2D shapes; uniform float isRock;
varying vec2 low; varying vec2 high; varying float between;
varying vec3 world; varying vec3 aside; varying vec3 over; varying vec3 front; varying float lit; varying float rise; varying vec3 tint;
void main() {
  vec4 paint = mix(texture2D(paints, low), texture2D(paints, high), between);
  // The background weighs nothing, so the edges keep their color.
  if (paint.a < 0.3) discard;
  vec3 color = paint.rgb / paint.a;
  color *= color * tint;
  vec4 shape = mix(texture2D(shapes, low), texture2D(shapes, high), between);
  vec3 way = shape.rgb / max(shape.a, 0.01) * 2.0 - 1.0;
  vec3 face = normalize(aside * way.x + vec3(0.0, way.y, 0.0) + front * way.z + 1e-4);
  float facing = dot(face, toSun);
  // Leaves let some of the sun through, and it is darker down between the trees.
  float direct = mix(max(facing * 0.75 + 0.25, 0.0), max(facing, 0.0), isRock);
  gl_FragColor = vec4(finish(color * (sun * direct * lit + around(face) * mix(0.45 + 0.55 * rise, 0.9, isRock)), world), 1.0);
}`

/** Three rings and a tip. How wide each ring is on a round tree goes along: on a slim one that comes from its height. */
function treeShape() {
  const at: number[] = []
  const wide: number[] = []
  const index: number[] = []
  for (const [high, round] of [[0.1, 0.16], [0.42, 0.42], [0.78, 0.3]]) {
    for (let i = 0; i < 6; i++) {
      at.push(Math.cos((i / 6) * Math.PI * 2), high, Math.sin((i / 6) * Math.PI * 2))
      wide.push(round, 0)
    }
  }
  at.push(0, 1, 0)
  wide.push(0, 0)
  for (let i = 0; i < 6; i++) {
    const next = (i + 1) % 6
    for (const ring of [0, 6]) index.push(ring + i, ring + 6 + i, ring + next, ring + next, ring + 6 + i, ring + 6 + next)
    index.push(12 + i, 18, 12 + next)
  }
  return [at, wide, index]
}

/** A boulder with uneven sides. */
function rockShape() {
  const random = randomFrom(4)
  const at: number[] = []
  const index: number[] = []
  for (const [high, wide, count] of [[-0.3, 0.55, 7], [0.35, 0.5, 7], [0.75, 0.24, 7]]) {
    for (let i = 0; i < count; i++) {
      const turn = (i / count) * Math.PI * 2 + random() * 0.5
      const by = wide * (0.7 + random() * 0.6)
      at.push(Math.cos(turn) * by, high + (random() - 0.5) * 0.3, Math.sin(turn) * by)
    }
  }
  at.push(0.05, 0.9, 0)
  for (let i = 0; i < 7; i++) {
    const next = (i + 1) % 7
    for (const ring of [0, 7]) index.push(ring + i, ring + 7 + i, ring + next, ring + next, ring + 7 + i, ring + 7 + next)
    index.push(14 + i, 21, 14 + next)
  }
  return [at, [], index]
}

/** Something that stands in many places, of which only those are drawn that have one now or had one before. */
class Stand {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly place: THREE.InstancedBufferAttribute
  private readonly kind: THREE.InstancedBufferAttribute
  count = 0

  constructor(most: number, [at, wide, index]: number[][], material: THREE.ShaderMaterial, share?: Stand) {
    const shape = new THREE.InstancedBufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setIndex(index) as THREE.InstancedBufferGeometry
    if (wide.length) shape.setAttribute('uv', new THREE.Float32BufferAttribute(wide, 2))
    this.place = share?.place ?? new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)
    this.kind = share?.kind ?? new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)
    shape.setAttribute('place', this.place).setAttribute('kind', this.kind)
    this.mesh = new THREE.Mesh(shape, material)
    this.mesh.frustumCulled = false
  }

  /** Where, a number of its own, how big it was, how big it gets and what it is. */
  add(x: number, y: number, own: number, was: number, is: number, kind: number) {
    if (this.count >= this.place.count) return
    this.place.setXYZW(this.count, x, y, 0, own)
    this.kind.setXYZW(this.count++, was, is, kind, 0)
  }

  /** Sends what was added. */
  done() {
    for (const x of [this.place, this.kind]) {
      x.clearUpdateRanges()
      x.addUpdateRange(0, this.count * 4)
      x.needsUpdate = true
    }
    this.mesh.geometry.instanceCount = this.count
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

/** Forests, rocks, ice and the lights of people at night. */
export class Growth {
  readonly group = new THREE.Group()
  private readonly trees: Stand
  private readonly shades: Stand
  private readonly rocks: Stand
  /** Those of the game, which stand where the others do. */
  private cards: Stand[] = []
  private readonly lamps: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly since = { value: 99 }
  private readonly isWide = { value: 0 }
  /** For each place: where in it, and three numbers of its own. */
  private readonly spots = new Float32Array(PLACES * 5)
  /** What stood there last: 0 is nothing, and above 1 it is of the biome that many less one. Trees, then rocks. */
  private readonly stood = [new Uint8Array(PLACES), new Uint8Array(PLACES)]
  private readonly sizes = [new Float32Array(PLACES), new Float32Array(PLACES)]

  constructor(private readonly light: Light, private readonly ground: GroundModel, ratio: { value: number }) {
    const random = randomFrom(5)
    const { spots } = this
    for (let i = 0; i < PLACES; i++) spots.set([((i % ROW) + random()) / ROW, (Math.floor(i / ROW) + random()) / ROW, random(), random(), random()], i * 5)
    const uniforms = { ...light.uniforms, ...ground.uniforms, ratio, since: this.since, isWide: this.isWide }
    this.trees = new Stand(PLACES, treeShape(), new THREE.ShaderMaterial({ uniforms, vertexShader: treeVertex, fragmentShader: treeFragment, side: THREE.DoubleSide }))
    this.shades = new Stand(PLACES, [[-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [], [0, 1, 2, 0, 2, 3]], new THREE.ShaderMaterial({ uniforms, vertexShader: shadeVertex, fragmentShader: shadeFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 }), this.trees)
    this.rocks = new Stand(PLACES >> 3, rockShape(), new THREE.ShaderMaterial({ uniforms, vertexShader: rockVertex, fragmentShader: rockFragment, side: THREE.DoubleSide }))

    const lamps: number[] = []
    for (let i = 0; i < VILLAGES; i++) {
      const [x, y] = [0.14 + random() * 0.72, 0.14 + random() * 0.72]
      const wide = 0.006 + random() * 0.012
      for (let k = 0; k < LAMPS; k++) lamps.push(x + (random() + random() - 1) * wide * 2, y + (random() + random() - 1) * wide * 2, random())
    }
    this.lamps = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3)), new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: lampVertex, fragmentShader: lampFragment }))
    this.lamps.frustumCulled = false
    this.lamps.renderOrder = 5
    this.trees.mesh.renderOrder = this.rocks.mesh.renderOrder = 1.5
    this.shades.mesh.renderOrder = 2.5
    this.group.add(this.trees.mesh, this.rocks.mesh, this.shades.mesh, this.lamps)
  }

  /** The game's trees, rocks and icebergs, which stay hidden until wear(). */
  dress({ uniforms }: Cards) {
    const all = { ...this.light.uniforms, ...this.ground.uniforms, ...uniforms, since: this.since, isWide: this.isWide }
    this.cards = [this.trees, this.rocks].map((stand, isRock) => {
      const card = new Stand(0, [[-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [], [0, 1, 2, 0, 2, 3]], new THREE.ShaderMaterial({ uniforms: { ...all, isRock: { value: isRock } }, vertexShader: cardVertex, fragmentShader: cardFragment, side: THREE.DoubleSide }), stand)
      card.mesh.renderOrder = 1.5
      card.mesh.geometry.instanceCount = stand.count
      card.mesh.visible = false
      this.group.add(card.mesh)
      return card
    })
    return this.cards.map((x) => x.mesh)
  }

  wear() {
    this.trees.mesh.visible = this.rocks.mesh.visible = false
    for (const x of this.cards) x.mesh.visible = true
  }

  /** Works out where something stands on this land. What stays the same there stays, the rest grows or goes. */
  show({ heights, colors, biomes, res }: LandPicture, size: number, isWide: boolean) {
    const { spots, stood, sizes, trees, rocks } = this
    const cells = res - 1
    const cell = size / cells
    const since = this.since.value
    const wide = this.isWide.value
    // On small maps the places are closer together than trees grow.
    const share = Math.min(1, (size / ROW / ROOM) ** 2)
    const most = Math.min(1, (size / 3000) ** 2)
    trees.count = rocks.count = 0
    for (let i = 0; i < PLACES; i++) {
      const s = i * 5
      const u = spots[s]
      const v = spots[s + 1]
      const cx = Math.min(cells - 1, (u * cells) | 0)
      const cz = Math.min(cells - 1, (v * cells) | 0)
      const at = cz * res + cx
      const height = heights[at]
      const flat = cz * cells + cx
      const biome = biomes[flat]
      let tree = 0
      let rock = 0
      if (height > 2) {
        const steep = Math.max(Math.abs(heights[at + 1] - height), Math.abs(heights[at + res] - height)) / cell
        const [forest, open, stones] = WOODS[biome]
        // Rocks lie in groups.
        const clump = Math.sin(u * 43 + Math.sin(v * 23) * 2) * Math.sin(v * 39 + Math.sin(u * 19) * 2) > 0.45 ? 3.2 : 0.3
        const wood = colors[flat * 4 + 3] / 255
        if (steep < 0.75 && height < 190 && spots[s + 2] < (open + (forest - open) * Math.min(1, wood * 1.25)) * share) tree = biome + 1
        else if (spots[s + 3] < stones * clump * (steep > 0.4 ? 2.2 : 1) * most) rock = biome + 1
      } else if (biome === B.Arctic && height < -9 && spots[s + 3] < ICE * most) rock = 7
      const moved = (since - (wide ? Math.hypot(u - 0.5, v - 0.5) * 1.3 : 0)) / GROWS
      const part = moved <= 0 ? 0 : moved >= 1 ? 1 : moved * moved * (3 - 2 * moved)
      for (let k = 0; k < 2; k++) {
        const is = k ? rock : tree
        const was = stood[k][i]
        if (!is && !was) continue
        const before = was ? sizes[k][i] : 0
        // What it was on screen the moment this came.
        const shown = before < 0 ? -before * (1 - part) : before >= 1 ? before - 1 + (2 - before) * part : before
        if (!is && shown < 0.02) {
          stood[k][i] = sizes[k][i] = 0
          continue
        }
        const kind = is || was
        ;(k ? rocks : trees).add(u, v, spots[s + 4], shown, is ? 1 : 0, kind - 1)
        stood[k][i] = kind
        // From 1 on it grows from what is over 1, and below 0 it goes from there.
        sizes[k][i] = is ? 1 + Math.min(0.999, shown) : -shown
      }
    }
    trees.done()
    rocks.done()
    for (const [i, x] of this.cards.entries()) x.mesh.geometry.instanceCount = (i ? rocks : trees).count
    this.shades.count = trees.count
    this.shades.mesh.geometry.instanceCount = trees.count
    this.since.value = 0
    this.isWide.value = isWide ? 1 : 0
  }

  update(seconds: number) {
    this.since.value = Math.min(99, this.since.value + seconds)
    const { value: night } = this.light.uniforms.night
    this.lamps.visible = night > 0
    this.shades.mesh.visible = night < 1
  }

  dispose() {
    for (const x of [this.trees, this.shades, this.rocks, ...this.cards]) x.dispose()
    this.lamps.geometry.dispose()
    this.lamps.material.dispose()
  }
}
