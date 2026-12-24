import * as THREE from 'three'
import { randomFrom } from '../../terrain/noise'
import { type GroundModel, ON_LAND } from './ground'
import { LIT, type Light } from './light'

const CLOUDS = 13
const PUFFS = 9
/** Low banks of mist over the water and the valleys. */
const MISTS = 20
/** How far clouds go before they begin again on the other side. */
const FAR = 118
const COUNT = CLOUDS * PUFFS + MISTS
/** Numbers for each puff: place, size, then strength, a number of its own, mist or not, and height of its cloud. */
const WIDE = 8

const puffVertex = /* glsl */ `
attribute vec4 spot; attribute vec4 kind; varying vec2 at; varying vec4 sort; varying vec3 world; varying vec3 right; varying vec3 up;
void main() {
  at = position.xy;
  sort = kind;
  right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  world = spot.xyz + (right * at.x + up * at.y * mix(0.72, 0.3, kind.z)) * spot.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const puffFragment = /* glsl */ `${LIT}${ON_LAND}
uniform sampler2D noise; varying vec2 at; varying vec4 sort; varying vec3 world; varying vec3 right; varying vec3 up;
void main() {
  float r = length(at);
  vec2 by = at * mix(0.2, 0.12, sort.z) + sort.y * vec2(7.3, 3.1);
  float frayed = texture2D(noise, by + time * 0.0016).r * 0.7 + texture2D(noise, by * 2.7 - time * 0.0025).a * 0.3;
  float thick = smoothstep(0.12, 0.75, (1.0 - r) * 1.15 + (frayed - 0.5) * 1.5) * smoothstep(1.0, 0.75, r);
  // Softly into hills, without an edge where they meet.
  thick *= smoothstep(0.0, mix(4.0, 1.4, sort.z), world.y - max(0.0, heightAt(onLand(world))) * tall) * sort.x;
  if (thick < 0.004) discard;
  vec3 normal = normalize(right * at.x + up * (at.y + (frayed - 0.5) * 1.4) + cross(right, up) * sqrt(max(0.0, 1.0 - r * r)));
  float lit = dot(normal, toSun) * 0.42 + 0.58;
  vec3 color = sun * mix(0.5, 0.3, sort.z) * lit * lit + around * (1.0 + 0.35 * at.y);
  gl_FragColor = vec4(finish(color, world), thick);
}`
const shadeVertex = /* glsl */ `
attribute vec4 spot; attribute vec4 kind; uniform vec3 toSun; varying vec2 at; varying vec2 sort;
void main() {
  at = position.xy;
  sort = kind.xy;
  vec2 below = spot.xz - toSun.xz / max(toSun.y, 0.3) * spot.y;
  gl_Position = kind.z > 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((below + position.xy * spot.w) / 120.0, 0.0, 1.0);
}`
const shadeFragment = 'uniform sampler2D noise; varying vec2 at; varying vec2 sort; void main() { float n = texture2D(noise, at * 0.2 + sort.y * vec2(7.3, 3.1)).r; gl_FragColor = vec4(smoothstep(0.1, 0.9, (1.0 - length(at)) * 1.2 + (n - 0.5)) * sort.x * 0.6); }'

/** Clouds with their shadows, and mist close to the water. */
export class Clouds {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  /** Their shadows from above, over more than the map. */
  readonly shade = new THREE.WebGLRenderTarget(192, 192, { depthBuffer: false, format: THREE.RedFormat })
  /** Height of the clouds. Mountains reach into them, but don't come out on top. */
  level = 27
  private readonly data = new THREE.InstancedInterleavedBuffer(new Float32Array(COUNT * WIDE), WIDE).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer
  private readonly home = new Float32Array(COUNT * 6)
  private readonly order = Uint16Array.from({ length: COUNT }, (_, i) => i)
  private readonly away = new Float32Array(COUNT)
  private readonly from = new Float32Array(COUNT * WIDE)
  private readonly shadows: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly camera = new THREE.Camera()

  constructor(light: Light, noise: THREE.Texture) {
    const random = randomFrom(11)
    const shape = new THREE.InstancedBufferGeometry()
    shape.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)).setIndex([0, 1, 2, 0, 2, 3])
    shape.setAttribute('spot', new THREE.InterleavedBufferAttribute(this.data, 4, 0)).setAttribute('kind', new THREE.InterleavedBufferAttribute(this.data, 4, 4))
    shape.instanceCount = COUNT
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({ vertexShader: puffVertex, fragmentShader: puffFragment, transparent: true, depthWrite: false }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
    this.shadows = new THREE.Mesh(shape, new THREE.ShaderMaterial({ uniforms: { toSun: light.uniforms.toSun, noise: { value: noise } }, vertexShader: shadeVertex, fragmentShader: shadeFragment, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide }))
    this.shadows.frustumCulled = false

    const { home } = this
    for (let c = 0; c < CLOUDS; c++) {
      const [x, z] = [(c / CLOUDS) * 2 * FAR - FAR + random() * 9, (random() * 2 - 1) * 92]
      const [y, size] = [random() * 7, 0.7 + random() * 0.75]
      for (let p = 0; p < PUFFS; p++) {
        const along = (p / (PUFFS - 1)) * 2 - 1
        // Flat below, with a heap in the middle.
        const big = (1 - Math.abs(along) * 0.55) * (4.2 + random() * 2.8) * size
        home.set([x + along * 11 * size, y + big * 0.42, z + (random() - 0.5) * 8 * size, big, random(), 0], (c * PUFFS + p) * 6)
      }
    }
    for (let i = CLOUDS * PUFFS; i < COUNT; i++) home.set([(random() * 2 - 1) * FAR, 0.7 + random() * 1.5, (random() * 2 - 1) * 60, 11 + random() * 11, random(), 1], i * 6)
  }

  /** Its material reads the land, which reads the shadows of the clouds. */
  attach(light: Light, ground: GroundModel) {
    this.mesh.material.uniforms = { ...light.uniforms, ...ground.uniforms }
  }

  update(renderer: THREE.WebGLRenderer, seconds: number, camera: THREE.Vector3, mist: number) {
    const { home, from, order, away, data } = this
    // Where clouds are between the camera and the island.
    const flat = Math.hypot(camera.x, camera.z) || 1
    const front = Math.min(62, (this.level * flat) / Math.max(1, camera.y)) / flat
    for (let i = 0; i < COUNT; i++) {
      const h = i * 6
      const o = i * WIDE
      const isMist = home[h + 5]
      const x = ((home[h] + seconds * (isMist ? 0.35 : 0.85) + 3 * FAR) % (2 * FAR)) - FAR
      const z = home[h + 2]
      const y = home[h + 1] + (isMist ? 0 : this.level)
      const middle = Math.min(Math.hypot(x, z) + 10, Math.hypot(x - camera.x * front, z - camera.z * front))
      const ends = Math.min(1, (FAR - Math.abs(x)) / 22)
      from[o] = x
      from[o + 1] = y
      from[o + 2] = z
      from[o + 3] = home[h + 3]
      // Thin above the middle, or there would be no island to see.
      from[o + 4] = isMist ? ends * 0.34 * mist : ends * Math.min(0.88, 0.1 + Math.max(0, (middle - 27) / 34))
      from[o + 5] = home[h + 4]
      from[o + 6] = isMist
      away[i] = -((x - camera.x) ** 2 + (y - camera.y) ** 2 + (z - camera.z) ** 2)
    }
    // From back to front. Hardly anything changes places between two frames, so this is quick.
    for (let i = 1; i < COUNT; i++) {
      const own = order[i]
      let k = i - 1
      for (; k >= 0 && away[order[k]] > away[own]; k--) order[k + 1] = order[k]
      order[k + 1] = own
    }
    const out = data.array
    for (let i = 0; i < COUNT; i++) for (let k = 0, o = order[i] * WIDE; k < WIDE; k++) out[i * WIDE + k] = from[o + k]
    data.needsUpdate = true
    renderer.setRenderTarget(this.shade)
    renderer.setClearColor(0, 0)
    renderer.clear()
    renderer.render(this.shadows, this.camera)
    renderer.setRenderTarget(null)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.shadows.material.dispose()
    this.shade.dispose()
  }
}
