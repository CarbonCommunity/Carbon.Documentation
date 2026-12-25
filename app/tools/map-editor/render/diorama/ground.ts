import * as THREE from 'three'
import type { LandPicture } from '../../terrain/land-picture'
import { LIT, type Light } from './light'

/** Units along each side of the map. */
export const EDGE = 100
/** Units along each side of the piece of sky whose shadows are worked out. */
export const SKY = 240
/** Pixels along each side of what the land is worked out in. */
const FINE = 768
/** Rows of the mesh. The light is finer than that. */
const ROWS = 320
const SHADOWS = 512

/** Takes a place in the model to one in the pictures of the land. `tall` is how long a metre is. */
export const ON_LAND = /* glsl */ `
uniform sampler2D heights; uniform sampler2D colors; uniform sampler2D shades; uniform sampler2D clouds; uniform float tall;
vec2 onLand(vec3 at) { return vec2(at.x, -at.z) / ${EDGE}.0 + 0.5; }
float isOver(vec2 uv) { vec2 inside = step(abs(uv - 0.5), vec2(0.5)); return inside.x * inside.y; }
// Towards the edge of the map the sea bed goes down to that of the open sea, so there is no square to see.
float heightAt(vec2 uv) { vec2 inside = smoothstep(0.0, 0.06, 0.5 - abs(uv - 0.5)); float h = texture2D(heights, uv).r; return h > 0.0 ? h * isOver(uv) : mix(-55.0, h, inside.x * inside.y); }
float sunAt(vec3 at) {
  vec2 uv = onLand(at);
  return mix(1.0, texture2D(shades, uv).r, isOver(uv)) * (1.0 - 0.5 * texture2D(clouds, at.xz / ${SKY}.0 + 0.5).r);
}`

const FULL = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'

/** Moves the land on screen a bit closer to the land it should be. A new island grows from its middle outwards. */
const flowHeights = /* glsl */ `
uniform sampler2D now; uniform sampler2D next; uniform float step0; uniform float front; uniform float bumpy; varying vec2 at;
void main() {
  float is = texture2D(now, at).r;
  // Four reads around the place even out the corners between cells.
  vec2 cell = vec2(bumpy) / vec2(textureSize(next, 0));
  float to = (texture2D(next, at + cell * vec2(0.35, 0.35)).r + texture2D(next, at + cell * vec2(-0.35, 0.35)).r + texture2D(next, at + cell * vec2(0.35, -0.35)).r + texture2D(next, at - cell * 0.35).r) * 0.25;
  float part = step0 * smoothstep(0.0, 0.25, front - length(at - 0.5));
  gl_FragColor = vec4(step0 >= 1.0 ? to : is + (to - is) * part, 0.0, 0.0, 1.0);
}`
const flowColors = /* glsl */ `
uniform sampler2D now; uniform sampler2D next; uniform float step0; uniform float front; varying vec2 at;
void main() {
  float part = step0 >= 1.0 ? 1.0 : step0 * smoothstep(0.0, 0.25, front - length(at - 0.5));
  vec4 is = texture2D(now, at);
  vec4 to = texture2D(next, at);
  // Eight bits would stop short of the last few steps.
  gl_FragColor = is + sign(to - is) * min(abs(to - is), max(abs(to - is) * part, part > 0.0 ? 0.005 : 0.0));
}`
/** Which way the ground faces, and how much of the sky it sees. */
const shapeOf = /* glsl */ `
uniform sampler2D heights; uniform float tall; varying vec2 at;
float h(vec2 by) { return texture2D(heights, at + by).r * tall; }
void main() {
  float cell = 1.0 / ${FINE}.0;
  float wide = 2.0 * cell * ${EDGE}.0;
  float middle = h(vec2(0.0));
  vec3 normal = normalize(vec3(h(vec2(-cell, 0.0)) - h(vec2(cell, 0.0)), wide, h(vec2(0.0, cell)) - h(vec2(0.0, -cell))));
  float hidden = 0.0;
  for (int i = 0; i < 16; i++) {
    float turn = float(i) * 2.399;
    float reach = (0.8 + float(i) * 0.75) / ${EDGE}.0;
    hidden += clamp((h(vec2(cos(turn), sin(turn)) * reach) - middle) / (reach * ${EDGE}.0) - 0.05, 0.0, 1.3);
  }
  gl_FragColor = vec4(normal.xz * 0.5 + 0.5, exp(-hidden * 0.16), 1.0);
}`
const shadowOf = /* glsl */ `
uniform sampler2D heights; uniform vec3 toSun; uniform float tall; varying vec2 at;
void main() {
  float from = max(0.0, texture2D(heights, at).r) * tall + 0.05;
  vec2 way = vec2(toSun.x, -toSun.z) / ${EDGE}.0;
  float lit = 1.0;
  float far = 0.35;
  for (int i = 0; i < 26; i++) {
    float over = texture2D(heights, at + way * far).r * tall - from - toSun.y * far;
    lit = min(lit, 1.0 - over / (0.25 + far * 0.055));
    far *= 1.19;
  }
  gl_FragColor = vec4(clamp(lit, 0.0, 1.0));
}`

const landVertex = /* glsl */ `
uniform sampler2D heights; uniform float tall; varying vec2 at; varying vec3 world; varying float height;
void main() {
  at = uv;
  height = texture2D(heights, uv).r;
  // The sea hides what is below it, so the ground stays close.
  world = vec3(position.x, max(height * tall, -1.5), position.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`
const landFragment = /* glsl */ `${LIT}${ON_LAND}
uniform sampler2D shape; uniform sampler2D noise; uniform mediump sampler2DArray rust; uniform float hasRust;
varying vec2 at; varying vec3 world; varying float height;
/** Two of them, turned, so that nobody sees it repeat. */
vec4 mixed(vec2 m, float size) {
  return mix(vec4(0.5), (texture2D(noise, m / size) + texture2D(noise, mat2(0.8, 0.6, -0.6, 0.8) * m / (size * 0.61))) * 0.5, 1.4);
}
/** How the game's own ground differs from its usual color here. Larger than in the game, as nobody would see it otherwise. */
vec3 rustAt(vec2 m, float layer) {
  vec3 usual = max(textureLod(rust, vec3(0.5, 0.5, layer), 12.0).rgb, vec3(0.02));
  return (texture(rust, vec3(m / 118.0, layer)).rgb + texture(rust, vec3(mat2(0.8, 0.6, -0.6, 0.8) * m / 37.0, layer)).rgb) * 0.5 / usual;
}
void main() {
  vec2 m = vec2(world.x, -world.z) / tall;
  vec4 wide = texture2D(noise, m / 1900.0);
  vec4 grain = mixed(m, 430.0);
  vec4 fine = texture2D(noise, m / 97.0);
  // Edges between two grounds are frayed, and not a slow change from one to the other.
  vec2 frayed = (grain.gb - 0.5) * 7.0 + (fine.gb - 0.5) * 9.0;
  vec4 paint = texture2D(colors, at + frayed * tall / ${EDGE}.0);
  vec3 color = pow(paint.rgb, vec3(2.2));
  vec4 form = texture2D(shape, at);
  vec3 normal = vec3(form.x * 2.0 - 1.0, 0.0, form.y * 2.0 - 1.0);
  normal.y = sqrt(max(0.02, 1.0 - dot(normal.xz, normal.xz)));
  float light = dot(color, vec3(0.3, 0.6, 0.1));
  float isSnowy = smoothstep(0.24, 0.42, light) * smoothstep(-0.02, 0.05, color.b - color.r * 0.86);
  float rocky = smoothstep(0.9, 0.76, normal.y);
  vec4 grit = mixed(m, 61.0);

  // Fields in slightly other colors, worn and lush places, tufts and stones.
  color = mix(vec3(light), color, 0.93) * mix(vec3(1.07, 1.0, 0.94), vec3(0.84), isSnowy) * (1.0 - 0.6 * min(light, 0.25) * (1.0 - isSnowy));
  color *= 0.42 + 0.32 * wide.r + 0.2 * grain.a + 0.34 * fine.r + 0.4 * grit.r;
  color = mix(color, color * vec3(1.08, 1.0, 0.86), smoothstep(0.5, 0.72, wide.a) * (1.0 - isSnowy));

  if (hasRust > 0.5) {
    vec3 own = mix(rustAt(m, 4.0), rustAt(m, 5.0), smoothstep(0.1, 0.5, paint.a));
    own = mix(own, rustAt(m, 2.0), smoothstep(0.1, 0.2, light) * (1.0 - isSnowy));
    own = mix(own, rustAt(m, 1.0), isSnowy);
    own = mix(own, rustAt(m, 3.0), rocky * (1.0 - 0.6 * isSnowy));
    color *= mix(vec3(1.0), clamp(own, 0.35, 2.2), 0.85);
  }

  // Rock is rough: gullies run down it, thin layers lie nearly level in it, and dark cliffs break out where it is steep.
  float side = smoothstep(0.35, 0.65, abs(normal.x) / (abs(normal.x) + abs(normal.z) + 1e-4));
  float down = height / 700.0 + grain.r * 0.1;
  float gully = mix(texture2D(noise, vec2(m.x / 300.0, down)).r, texture2D(noise, vec2(m.y / 300.0, down)).r, side);
  float crack = mix(texture2D(noise, vec2(m.x / 70.0, down * 4.0)).a, texture2D(noise, vec2(m.y / 70.0, down * 4.0)).a, side);
  float layer = texture2D(noise, vec2((m.x + m.y) / 900.0, height / 41.0 + wide.a * 0.8)).r;
  float broken = (gully - 0.5) * 0.36 + (grain.a - 0.5) * 0.3 + (crack - 0.5) * 0.34 + (grit.a - 0.5) * 0.2 + (layer - 0.5) * 0.1;
  float cliff = smoothstep(0.735, 0.63, normal.y + broken);
  float worn = smoothstep(0.56, 0.36, gully) * 0.24 + smoothstep(0.52, 0.36, crack) * 0.4 + smoothstep(0.44, 0.38, layer) * 0.12;
  vec3 bare = mix(vec3(0.17, 0.158, 0.142), color, 0.35) * (1.12 - worn) * (0.4 + 1.1 * grit.r);
  bare = mix(bare, bare * vec3(0.34, 0.345, 0.37) * (0.35 + 1.3 * crack), cliff);
  color = mix(color, bare, max(rocky * mix(1.0, 0.35, isSnowy), cliff));
  vec2 bump = (fine.gb - 0.5) * (0.24 + 0.9 * rocky) + (grain.gb - 0.5) * (0.14 + 0.6 * rocky) + (grit.gb - 0.5) * (0.24 + 0.9 * rocky);
  normal = normalize(normal + vec3(bump.x, 0.0, -bump.y));

  // Below the trees it is dark. Their shadows reach a bit further than they do.
  float wood = max(paint.a, texture2D(colors, at + frayed * tall / ${EDGE}.0 + vec2(toSun.x, -toSun.z) * 9.0 * tall / ${EDGE}.0).a * 0.7);
  color *= 1.0 - 0.38 * smoothstep(0.1, 0.75, wood);
  // Wet sand.
  color *= mix(0.5, 1.0, smoothstep(0.1, 1.6, height + fine.r));
  float direct = max(dot(normal, toSun), 0.0) * sunAt(world);
  gl_FragColor = vec4(finish(color * (sun * direct + around(normal) * form.z), world), 1.0);
}`

const seaVertex = 'varying vec3 world; void main() { world = position; gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0); }'
const seaFragment = /* glsl */ `${LIT}${ON_LAND}
uniform sampler2D noise; varying vec3 world;
void main() {
  vec2 uv = onLand(world);
  vec2 m = world.xz / tall;
  float depth = max(0.0, -heightAt(uv));
  float away = distance(cameraPosition, world);
  vec3 view = (cameraPosition - world) / away;
  vec4 a = texture2D(noise, m / 2300.0 + vec2(time * 0.0008, time * 0.0005));
  vec4 b = texture2D(noise, m.yx / 760.0 - vec2(time * 0.0021, -time * 0.0014));
  vec4 c = texture2D(noise, m / 210.0 + vec2(-time * 0.006, time * 0.007));
  // Ripples too small to see even each other out.
  float calm = 1.0 / (1.0 + away * 0.006);
  vec2 slope = ((a.gb - 0.5) * 0.24 + (b.gb - 0.5) * 0.3 + (c.gb - 0.5) * 0.34) * calm * smoothstep(-2.0, 12.0, depth);
  vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));
  float lit = sunAt(world);

  // Water takes the red out of light first and the blue last, along the whole way down and back.
  float day = clamp(dot(zenith, vec3(0.2126, 0.7152, 0.0722)) / 0.2, 0.0, 1.0) * mix(0.72, 1.0, lit);
  vec3 passed = exp(-depth * (0.6 / max(view.y, 0.2) + 1.0) * vec3(0.62, 0.21, 0.15)) * isOver(uv);
  vec3 bed = pow(texture2D(colors, uv + slope * 0.01).rgb, vec3(2.2)) * (sun * max(toSun.y, 0.0) * lit + sky) * mix(0.5, 1.0, smoothstep(0.0, 2.0, depth));
  vec3 body = mix(vec3(0.075, 0.18, 0.25), vec3(0.033, 0.082, 0.185), 1.0 - exp(-depth * 0.11)) * (0.9 + 0.25 * a.r) * day;
  vec3 color = bed * passed + body * (1.0 - passed);

  // From afar the slopes that face the camera win, so the sea never mirrors like flat glass.
  float edge = min(0.02 + 0.98 * pow(1.0 - max(dot(normal, view), 0.0), 5.0), 0.5);
  vec3 mirrored = reflect(-view, normal);
  mirrored.y = max(mirrored.y, 0.03);
  color = mix(color, skyAt(normalize(mirrored)) * (0.86 + 0.3 * texture2D(noise, m / 7000.0 + time * 0.0003).r), edge);
  vec3 rough = normalize(vec3(slope.x * 2.2, 1.0, slope.y * 2.2));
  color += sun * pow(max(dot(rough, normalize(view + toSun)), 0.0), 260.0) * 0.5 * lit;

  // A thin line of surf that comes and goes, and a wave or two behind it.
  float near = depth + (c.r - 0.5) * 1.6;
  float roll = fract(depth * 0.2 + time * 0.07 + b.r * 1.6);
  float wave = smoothstep(0.72, 0.97, roll) * smoothstep(1.0, 0.98, roll) * smoothstep(5.0, 1.0, depth) * smoothstep(0.4, 0.62, c.a);
  float wash = smoothstep(1.0 + 0.5 * sin(time * 0.6 + b.r * 20.0), 0.1, near) * smoothstep(0.3, 0.55, c.a * 0.6 + b.a * 0.4);
  float foam = clamp(wash * 0.8 + wave * 0.5, 0.0, 0.85) * step(0.001, depth);
  color = mix(color, vec3(0.6, 0.66, 0.7) * (sun * 0.3 * lit + sky * 0.9), foam);
  gl_FragColor = vec4(finish(color, world), 1.0);
}`

const skyVertex = 'varying vec3 way; uniform mat4 unproject; void main() { vec4 end = unproject * vec4(position.xy, 1.0, 1.0); way = end.xyz / end.w - cameraPosition; gl_Position = vec4(position.xy, 1.0, 1.0); }'
const skyFragment = /* glsl */ `${LIT}
varying vec3 way;
void main() {
  vec3 to = normalize(way);
  vec3 color = skyAt(to) + sun * smoothstep(0.9995, 0.9998, dot(to, toSun)) * 8.0 * (1.0 - night * 0.9);
  vec2 dome = to.xz / (0.35 + max(to.y, 0.0));
  float star = fract(sin(dot(floor(dome * 90.0), vec2(12.99, 78.23))) * 43758.5);
  color += night * 0.5 * smoothstep(0.012, 0.0, abs(star - 0.5)) * smoothstep(0.5, 0.1, length(fract(dome * 90.0) - 0.5)) * smoothstep(0.02, 0.2, to.y);
  gl_FragColor = vec4(graded(color), 1.0);
}`

const target = (size: number, options: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...options })

/** The land and the sea around it, worked out on the graphics card so land can flow into other land. */
export class GroundModel {
  readonly group = new THREE.Group()
  /** What everything that stands on the land reads. */
  readonly uniforms: Record<'heights' | 'colors' | 'shades' | 'shape' | 'clouds' | 'noise', { value: THREE.Texture | null }> & Record<'tall' | 'hasRust', { value: number }> & Record<'rust', { value: THREE.Texture | null }>
  readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private heights = [target(FINE, { type: THREE.HalfFloatType, format: THREE.RedFormat }), target(FINE, { type: THREE.HalfFloatType, format: THREE.RedFormat })]
  private colors = [target(FINE), target(FINE)]
  private readonly shape = target(FINE)
  private readonly shades = target(SHADOWS, { format: THREE.RedFormat })
  private readonly screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  private readonly camera = new THREE.Camera()
  private readonly flow = { now: { value: null as THREE.Texture | null }, next: { value: null as THREE.Texture | null }, step0: { value: 1 }, front: { value: 9 }, bumpy: { value: 1 } }
  private readonly passes: Record<'heights' | 'colors' | 'shape' | 'shadow', THREE.ShaderMaterial>
  private readonly next: { heights: THREE.DataTexture | null; colors: THREE.DataTexture | null } = { heights: null, colors: null }
  private readonly made: { dispose(): void }[] = []
  private readonly litFrom = new THREE.Vector3()
  /** Since the land began to change (seconds). Below zero when it doesn't. */
  private since = -1
  private isGrowing = false
  private isEmpty = true
  /** The land has to be there soon, as the map is about to open. */
  isHurried = false

  constructor(private readonly renderer: THREE.WebGLRenderer, light: Light, noise: THREE.Texture, clouds: THREE.Texture, unproject: { value: THREE.Matrix4 }) {
    this.uniforms = { heights: { value: null }, colors: { value: null }, shades: { value: this.shades.texture }, shape: { value: this.shape.texture }, clouds: { value: clouds }, noise: { value: noise }, tall: { value: 1 }, rust: { value: null }, hasRust: { value: 0 } }
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ uniforms, vertexShader: FULL, fragmentShader, depthTest: false, depthWrite: false })
    this.passes = { heights: pass(flowHeights, this.flow), colors: pass(flowColors, this.flow), shape: pass(shapeOf, this.uniforms), shadow: pass(shadowOf, { ...this.uniforms, toSun: light.uniforms.toSun }) }
    this.screen.frustumCulled = false

    const uniforms = { ...light.uniforms, ...this.uniforms }
    const land = new THREE.PlaneGeometry(EDGE, EDGE, ROWS, ROWS).rotateX(-Math.PI / 2)
    const sea = new THREE.CircleGeometry(2600, 48).rotateX(-Math.PI / 2)
    const relief = new THREE.Mesh(land, new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment }))
    const water = new THREE.Mesh(sea, new THREE.ShaderMaterial({ uniforms, vertexShader: seaVertex, fragmentShader: seaFragment }))
    this.sky = new THREE.Mesh(this.screen.geometry, new THREE.ShaderMaterial({ uniforms: { ...light.uniforms, unproject }, vertexShader: skyVertex, fragmentShader: skyFragment, depthWrite: false, depthFunc: THREE.LessEqualDepth }))
    // The water first: most ground is below it, and isn't drawn at all then.
    for (const [i, x] of [water, relief, this.sky].entries()) {
      x.renderOrder = i
      x.frustumCulled = false
      this.group.add(x)
      this.made.push(x.material)
    }
    this.made.push(land, sea, this.screen.geometry, ...Object.values(this.passes), ...this.heights, ...this.colors, this.shape, this.shades)
  }

  /** Flows into other land. A new island comes out of the sea from its middle. */
  show({ heights, colors, res }: LandPicture, isGrowing: boolean) {
    // Half as many bits as the sources have, as any card can smooth those.
    const half = new Uint16Array(heights.length)
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i])
    const high = new THREE.DataTexture(half, res, res, THREE.RedFormat, THREE.HalfFloatType)
    const paint = new THREE.DataTexture(colors, res - 1, res - 1)
    for (const x of [high, paint]) {
      x.minFilter = x.magFilter = THREE.LinearFilter
      x.needsUpdate = true
    }
    this.next.heights?.dispose()
    this.next.colors?.dispose()
    this.next.heights = high
    this.next.colors = paint
    if (isGrowing || this.since < 0) this.since = 0
    if (isGrowing || !this.since) this.isGrowing = isGrowing
    this.quiet = 0
  }

  /** The game's own ground from now on. */
  dress(rust: THREE.Texture) {
    this.uniforms.rust.value = rust
    this.uniforms.hasRust.value = 1
  }

  get isMoving() {
    return this.since >= 0
  }

  /** Seconds since the last picture came. */
  private quiet = 0

  /** Works out what changed since the last frame. Gives whether the land still moves. */
  update(seconds: number, light: Light, isInstant: boolean) {
    const { flow, passes, next, uniforms } = this
    let isMoving = this.since >= 0 && !!next.heights
    if (isMoving) {
      if (this.isEmpty) this.clear()
      this.since += seconds
      this.quiet += seconds
      const isDone = isInstant || this.quiet > (this.isGrowing ? 2.6 : 0.8)
      flow.step0.value = isDone ? 1 : 1 - Math.exp(-seconds * (this.isHurried ? 13 : this.isGrowing ? 3.4 : 9))
      flow.front.value = this.isGrowing ? this.since * (this.isHurried ? 4 : 0.75) : 9
      for (const key of ['heights', 'colors'] as const) {
        const pair = this[key]
        flow.now.value = pair[0].texture
        flow.next.value = next[key]
        this.run(passes[key], pair[1])
        pair.reverse()
        uniforms[key].value = pair[0].texture
      }
      if (isDone) this.since = -1
    }
    if (isMoving || this.wasTall !== uniforms.tall.value) {
      this.wasTall = uniforms.tall.value
      this.run(passes.shape, this.shape)
      this.litFrom.set(0, 0, 0)
      isMoving = true
    }
    if (this.litFrom.distanceToSquared(light.uniforms.toSun.value) > 4e-6) {
      this.litFrom.copy(light.uniforms.toSun.value)
      this.run(passes.shadow, this.shades)
    }
    return isMoving
  }

  private wasTall = 0

  /** Nothing but sea to begin with. */
  private clear() {
    const { renderer } = this
    this.isEmpty = false
    renderer.setClearColor(new THREE.Color(-55, 0, 0), 1)
    for (const x of this.heights) this.wipe(x)
    renderer.setClearColor(new THREE.Color(0.35, 0.3, 0.2), 0)
    for (const x of this.colors) this.wipe(x)
    renderer.setRenderTarget(null)
  }

  private wipe(into: THREE.WebGLRenderTarget) {
    this.renderer.setRenderTarget(into)
    this.renderer.clear(true, false, false)
  }

  private run(material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget) {
    this.screen.material = material
    this.renderer.setRenderTarget(into)
    this.renderer.render(this.screen, this.camera)
    this.renderer.setRenderTarget(null)
  }

  dispose() {
    for (const x of this.made) x.dispose()
    this.next.heights?.dispose()
    this.next.colors?.dispose()
  }
}

/** Soft noise that repeats: its height, which way it leans (x and y), and other noise. */
export function noisePicture() {
  const size = 256
  const values = new Float32Array(size * size)
  const other = new Float32Array(size * size)
  for (const [out, seed] of [[values, 1], [other, 7]] as const) {
    for (let step = 64, strength = 0.5; step >= 2; step /= 2, strength *= 0.52) {
      const count = size / step
      const dots = Float32Array.from({ length: count * count }, (_, i) => {
        const x = Math.sin((i + 1) * 12.9898 * seed + step * 78.233) * 43758.5453
        return x - Math.floor(x)
      })
      for (let y = 0; y < size; y++) {
        const fy = y / step
        const y0 = Math.floor(fy)
        const v = (fy - y0) ** 2 * (3 - 2 * (fy - y0))
        const top = y0 * count
        const bottom = ((y0 + 1) % count) * count
        for (let x = 0; x < size; x++) {
          const fx = x / step
          const x0 = Math.floor(fx)
          const u = (fx - x0) ** 2 * (3 - 2 * (fx - x0))
          const x1 = (x0 + 1) % count
          out[y * size + x] += ((dots[top + x0] * (1 - u) + dots[top + x1] * u) * (1 - v) + (dots[bottom + x0] * (1 - u) + dots[bottom + x1] * u) * v) * strength
        }
      }
    }
  }
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const lean = (a: number, b: number) => 128 + (values[a] - values[b]) * 900
      data.set([values[i] * 255, Math.min(255, Math.max(0, lean(y * size + ((x + 255) & 255), y * size + ((x + 1) & 255)))), Math.min(255, Math.max(0, lean(((y + 255) & 255) * size + x, ((y + 1) & 255) * size + x))), other[i] * 255], i * 4)
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
