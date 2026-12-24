import * as THREE from 'three'
import { randomFrom } from '../../terrain/noise'
import { EDGE, type GroundModel, ON_LAND } from './ground'
import { LIT, type Light } from './light'

/** Trees along each side of the map. Most of these places stay empty. */
const TREES = 118
const VILLAGES = 24
const LAMPS = 14
const FLAKES = 420

const treeVertex = /* glsl */ `${LIT}${ON_LAND}
attribute vec4 place; uniform float small; varying vec3 color; varying vec3 world;
void main() {
  vec4 paint = texture2D(colors, place.xy);
  float height = texture2D(heights, place.xy).r;
  // Where the forest is thin only some places have a tree. As land changes they grow or shrink away by themselves.
  float size = smoothstep(place.z * 0.75, place.z * 0.75 + 0.22, paint.a) * step(0.9, height) * small * (0.75 + place.w * 0.6);
  vec3 ground = pow(paint.rgb, vec3(2.2));
  float isSnowy = smoothstep(0.3, 0.55, ground.b);
  // Slim in the cold, round and wide where it is wet and warm.
  float isRound = smoothstep(0.045, 0.02, ground.r);
  vec3 shape = position * vec3(mix(1.0, 1.35, isRound), mix(1.0, 0.82, isRound), mix(1.0, 1.35, isRound)) * size;
  float turn = place.w * 40.0;
  shape.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * shape.xz;
  shape.x += sin(time * 1.4 + place.x * 60.0) * shape.y * 0.035;
  world = vec3((place.x - 0.5) * ${EDGE}.0, height * tall - 0.05, (0.5 - place.y) * ${EDGE}.0) + shape;
  vec3 face = normalize(vec3(shape.x, size * 0.35, shape.z) + 1e-4);
  vec3 leaf = mix(ground * 0.85, vec3(0.03, 0.075, 0.04), 0.42 * (1.0 - isSnowy)) * (0.75 + place.w * 0.6);
  leaf = mix(leaf, vec3(0.05, 0.085, 0.075), isSnowy * 0.75);
  leaf = mix(leaf, vec3(0.72, 0.78, 0.82), isSnowy * step(0.6, uv.y));
  float lit = size > 0.02 ? sunAt(vec3(world.x, 0.0, world.z)) : 1.0;
  color = leaf * (sun * max(dot(face, toSun) * 0.75 + 0.25, 0.0) * lit + around * (0.45 + 0.6 * uv.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (size < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`
const treeFragment = `${LIT} varying vec3 color; varying vec3 world; void main() { gl_FragColor = vec4(finish(color, world), 1.0); }`

const lampVertex = /* glsl */ `
uniform sampler2D heights; uniform sampler2D colors; uniform float tall; uniform float night; uniform float time; uniform float ratio; varying float bright;
void main() {
  vec2 uv = position.xy;
  float height = texture2D(heights, uv).r;
  float slope = abs(texture2D(heights, uv + vec2(0.006, 0.0)).r - height) + abs(texture2D(heights, uv + vec2(0.0, 0.006)).r - height);
  // People switch them on one after the other.
  bright = smoothstep(position.z, position.z + 0.12, night * 1.12) * step(1.4, height) * step(height, 60.0) * step(slope, 9.0) * (0.75 + 0.25 * sin(time * (2.0 + position.z * 5.0) + position.z * 90.0));
  gl_Position = bright < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4((uv.x - 0.5) * ${EDGE}.0, height * tall + 0.3, (0.5 - uv.y) * ${EDGE}.0, 1.0);
  gl_PointSize = (4.0 + position.z * 4.0) * ratio;
}`
const lampFragment = 'varying float bright; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float glow = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(vec3(1.0, 0.66, 0.3) * (glow * glow * 0.75 + smoothstep(0.42, 0.2, r)) * bright, 1.0); }'

const flakeVertex = /* glsl */ `
uniform sampler2D heights; uniform sampler2D colors; uniform float tall; uniform float time; uniform float ratio; uniform vec3 around; uniform vec3 sun; varying vec4 color;
void main() {
  float down = fract(position.z + time * 0.055);
  vec2 uv = position.xy + vec2(sin(time * 0.5 + position.z * 30.0), cos(time * 0.4 + position.z * 50.0)) * 0.006 + vec2(down * 0.03, 0.0);
  vec3 ground = texture2D(colors, uv).rgb;
  float height = texture2D(heights, uv).r;
  float isCold = smoothstep(0.62, 0.74, min(ground.b, ground.r)) * step(0.5, height);
  color = vec4((around * 1.8 + sun * 0.35), isCold * smoothstep(0.0, 0.12, down) * smoothstep(1.0, 0.85, down) * 0.85);
  gl_Position = isCold < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4((uv.x - 0.5) * ${EDGE}.0, max(height, 0.0) * tall + (1.0 - down) * 9.0, (0.5 - uv.y) * ${EDGE}.0, 1.0);
  gl_PointSize = (1.6 + position.x * 1.2) * ratio;
}`
const flakeFragment = 'varying vec4 color; void main() { gl_FragColor = vec4(sqrt(color.rgb), color.a * smoothstep(0.5, 0.2, length(gl_PointCoord - 0.5))); }'

/** Two cones on top of each other. How high a corner is goes along, for its color. */
function treeShape() {
  const at: number[] = []
  const high: number[] = []
  for (const [low, top, wide] of [[0, 1.15, 0.52], [0.6, 1.75, 0.36]]) {
    for (let i = 0; i < 5; i++) {
      const [a, b] = [(i / 5) * Math.PI * 2, ((i + 1) / 5) * Math.PI * 2]
      at.push(Math.cos(b) * wide, low, Math.sin(b) * wide, Math.cos(a) * wide, low, Math.sin(a) * wide, 0, top, 0)
      high.push(0, low / 1.75, 0, low / 1.75, 0, top / 1.75)
    }
  }
  return new THREE.InstancedBufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(high, 2)) as THREE.InstancedBufferGeometry
}

/** Forests, the lights of people at night and falling snow. All of it reads the land by itself, so it changes along. */
export class Growth {
  readonly group = new THREE.Group()
  readonly small = { value: 1 }
  private readonly lamps: THREE.Points
  private readonly made: { dispose(): void }[] = []

  constructor(private readonly light: Light, ground: GroundModel, ratio: { value: number }) {
    const random = randomFrom(5)
    const uniforms = { ...light.uniforms, ...ground.uniforms, ratio, small: this.small }

    const places = new Float32Array(TREES * TREES * 4)
    for (let i = 0; i < TREES * TREES; i++) places.set([((i % TREES) + random() * 0.94) / TREES, (Math.floor(i / TREES) + random() * 0.94) / TREES, 0.12 + random() * 0.88, random()], i * 4)
    const trees = treeShape().setAttribute('place', new THREE.InstancedBufferAttribute(places, 4)) as THREE.InstancedBufferGeometry
    trees.instanceCount = TREES * TREES
    const wood = new THREE.Mesh(trees, new THREE.ShaderMaterial({ uniforms, vertexShader: treeVertex, fragmentShader: treeFragment }))

    const lamps: number[] = []
    for (let i = 0; i < VILLAGES; i++) {
      const [x, y] = [0.14 + random() * 0.72, 0.14 + random() * 0.72]
      const wide = 0.008 + random() * 0.018
      for (let k = 0; k < LAMPS; k++) lamps.push(x + (random() + random() - 1) * wide * 2, y + (random() + random() - 1) * wide * 2, random())
    }
    const additive = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
    this.lamps = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3)), new THREE.ShaderMaterial({ ...additive, vertexShader: lampVertex, fragmentShader: lampFragment }))
    const flakes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: FLAKES * 3 }, random), 3)), new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, vertexShader: flakeVertex, fragmentShader: flakeFragment }))
    for (const [x, order] of [[wood, 1.5], [this.lamps, 5], [flakes, 6]] as [THREE.Mesh | THREE.Points, number][]) {
      x.renderOrder = order
      x.frustumCulled = false
      this.group.add(x)
      this.made.push(x.geometry, x.material as THREE.Material)
    }
  }

  update() {
    this.lamps.visible = this.light.uniforms.night.value > 0
  }

  dispose() {
    for (const x of this.made) x.dispose()
  }
}
