import * as THREE from 'three'
import type { LandPicture } from '../../terrain/land-picture'
import { LIT, type Light } from './light'

/** Units along each side of the map. */
export const EDGE = 100
/** How much higher than wide things are drawn. */
export const TALL = 1.7
/** Pixels along each side of what the land is worked out in. */
const FINE = 512
/** Rows of the mesh. The light is finer than that. */
const ROWS = 288
const SHADOWS = 384

/** Takes a place in the model to one in the pictures of the land. */
export const ON_LAND = /* glsl */ `
uniform sampler2D heights; uniform sampler2D colors; uniform sampler2D shades; uniform sampler2D clouds; uniform float tall;
vec2 onLand(vec3 at) { return vec2(at.x, -at.z) / ${EDGE}.0 + 0.5; }
float isOver(vec2 uv) { vec2 inside = step(abs(uv - 0.5), vec2(0.5)); return inside.x * inside.y; }
// Towards the edge of the map the sea bed goes down to that of the open sea, so there is no square to see.
float heightAt(vec2 uv) { vec2 inside = smoothstep(0.0, 0.06, 0.5 - abs(uv - 0.5)); float h = texture2D(heights, uv).r; return h > 0.0 ? h * isOver(uv) : mix(-55.0, h, inside.x * inside.y); }
float sunAt(vec3 at) {
  vec2 uv = onLand(at);
  return mix(1.0, texture2D(shades, uv).r, isOver(uv)) * (1.0 - 0.62 * min(1.0, texture2D(clouds, at.xz / 240.0 + 0.5).r));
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
uniform sampler2D shape; uniform sampler2D noise;
varying vec2 at; varying vec3 world; varying float height;
void main() {
  vec4 paint = texture2D(colors, at);
  vec3 color = pow(paint.rgb, vec3(2.2));
  vec4 form = texture2D(shape, at);
  vec3 grain = texture2D(noise, at * 9.0).rgb;
  vec3 fine = texture2D(noise, at * 31.0).rgb;
  vec3 normal = vec3(form.x * 2.0 - 1.0, 0.0, form.y * 2.0 - 1.0);
  normal.y = sqrt(max(0.02, 1.0 - dot(normal.xz, normal.xz)));
  normal = normalize(normal + vec3(fine.g + grain.g - 1.0, 0.0, fine.b + grain.b - 1.0) * (0.35 + 0.8 * (1.0 - normal.y)));
  color *= 0.78 + 0.44 * mix(grain.r, fine.r, 0.5);
  // Trees shade the ground they stand on.
  color *= 1.0 - paint.a * 0.45;
  color *= mix(0.55, 1.0, smoothstep(0.15, 1.6, height + grain.r));
  float direct = max(dot(normal, toSun), 0.0) * sunAt(world);
  vec3 light = sun * direct + around * (0.6 + 0.4 * normal.y) * form.z + sun * 0.05 * form.z * (1.0 - normal.y);
  gl_FragColor = vec4(finish(color * light, world), 1.0);
}`

const seaVertex = 'varying vec3 world; void main() { world = position; gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0); }'
const seaFragment = /* glsl */ `${LIT}${ON_LAND}
uniform sampler2D noise; uniform float wavy; varying vec3 world;
void main() {
  vec2 uv = onLand(world);
  float depth = max(0.0, -heightAt(uv));
  float away = distance(cameraPosition, world);
  vec4 a = texture2D(noise, world.xz * 0.021 + vec2(time * 0.0065, time * 0.004));
  vec4 b = texture2D(noise, world.zx * 0.057 - vec2(time * 0.011, -time * 0.007));
  vec4 c = texture2D(noise, world.xz * 0.17 + vec2(-time * 0.02, time * 0.024));
  float calm = 1.0 / (1.0 + away * 0.004);
  vec2 tilt = ((a.gb - 0.5) * 0.5 + (b.gb - 0.5) * 0.6 + (c.gb - 0.5) * 0.5) * calm * mix(0.35, 1.0, smoothstep(0.0, 14.0, depth));
  vec3 normal = normalize(vec3(tilt.x, 1.0, tilt.y));
  vec3 view = (cameraPosition - world) / away;
  float lit = sunAt(world);

  // The bed shows through where it is shallow, and red goes first.
  vec3 bed = pow(texture2D(colors, uv + tilt * 0.006).rgb, vec3(2.2)) * 0.8;
  vec3 through = exp(-depth * vec3(0.3, 0.1, 0.085)) * isOver(uv);
  vec3 body = mix(vec3(0.016, 0.21, 0.2), vec3(0.008, 0.055, 0.085), 1.0 - exp(-depth * 0.055));
  vec3 color = mix(body, bed, through) * (sun * (0.3 + 0.55 * toSun.y) * lit + around);

  float edge = 0.02 + 0.6 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
  vec3 mirrored = reflect(-view, normal);
  mirrored.y = abs(mirrored.y);
  color = mix(color, skyAt(mirrored), edge);
  float glint = pow(max(dot(normalize(vec3(tilt.x * 2.6, 1.0, tilt.y * 2.6)), normalize(view + toSun)), 0.0), 340.0);
  color += sun * glint * 2.2 * lit;

  // Waves come in along the depth lines, and break up as they reach the beach.
  float near = depth * wavy;
  float run = fract(near * 0.13 + time * 0.085 + a.r * 1.5);
  float crest = smoothstep(0.62, 0.97, run) * smoothstep(1.0, 0.97, run) * smoothstep(13.0, 1.5, near) * smoothstep(0.38, 0.6, b.r * 0.6 + c.r * 0.4);
  float wash = smoothstep(1.5 + sin(time * 0.7 + a.r * 14.0) * 0.8, 0.0, near + c.r * 0.9 - 0.3);
  float caps = smoothstep(0.735, 0.8, b.r * 0.55 + c.r * 0.45) * smoothstep(9.0, 30.0, depth) * 0.35 * calm;
  float foam = clamp(crest * 0.75 + wash * 0.85 + caps, 0.0, 1.0);
  color = mix(color, vec3(0.82, 0.88, 0.88) * (sun * 0.42 * lit + around * 1.25), foam);
  gl_FragColor = vec4(finish(color, world), 1.0);
}`

const skyVertex = 'varying vec3 way; uniform mat4 unproject; void main() { vec4 end = unproject * vec4(position.xy, 1.0, 1.0); way = end.xyz / end.w - cameraPosition; gl_Position = vec4(position.xy, 1.0, 1.0); }'
const skyFragment = /* glsl */ `${LIT}
varying vec3 way; uniform sampler2D noise;
void main() {
  vec3 to = normalize(way);
  vec3 color = skyAt(to) + sun * smoothstep(0.9993, 0.9997, dot(to, toSun)) * 4.0;
  vec2 dome = to.xz / (0.35 + max(to.y, 0.0));
  vec2 cell = floor(dome * 90.0);
  float star = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5);
  color += night * smoothstep(0.012, 0.0, abs(star - 0.5)) * smoothstep(0.5, 0.1, length(fract(dome * 90.0) - 0.5)) * smoothstep(0.02, 0.2, to.y) * (0.6 + 0.4 * sin(time * 2.0 + star * 900.0));
  float veil = texture2D(noise, dome * 0.16 + time * 0.0006).r * 0.6 + texture2D(noise, dome * 0.4 + 0.3).r * 0.4;
  color = mix(color, horizon * 1.25 + sun * 0.07, smoothstep(0.5, 0.75, veil) * smoothstep(0.0, 0.12, to.y) * 0.45);
  color = color * (2.51 * color + 0.03) / (color * (2.43 * color + 0.59) + 0.14);
  gl_FragColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`

const target = (size: number, options: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...options })

/** The land and the sea around it, worked out on the graphics card so land can flow into other land. */
export class GroundModel {
  readonly group = new THREE.Group()
  /** What everything that stands on the land reads. */
  readonly uniforms: Record<'heights' | 'colors' | 'shades' | 'shape' | 'clouds' | 'noise', { value: THREE.Texture | null }> & Record<'tall' | 'wavy', { value: number }>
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

  constructor(private readonly renderer: THREE.WebGLRenderer, light: Light, noise: THREE.Texture, clouds: THREE.Texture) {
    this.uniforms = { heights: { value: null }, colors: { value: null }, shades: { value: this.shades.texture }, shape: { value: this.shape.texture }, clouds: { value: clouds }, noise: { value: noise }, tall: { value: 1 }, wavy: { value: 1 } }
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ uniforms, vertexShader: FULL, fragmentShader, depthTest: false, depthWrite: false })
    this.passes = { heights: pass(flowHeights, this.flow), colors: pass(flowColors, this.flow), shape: pass(shapeOf, this.uniforms), shadow: pass(shadowOf, { ...this.uniforms, toSun: light.uniforms.toSun }) }
    this.screen.frustumCulled = false

    const uniforms = { ...light.uniforms, ...this.uniforms }
    const land = new THREE.PlaneGeometry(EDGE, EDGE, ROWS, ROWS).rotateX(-Math.PI / 2)
    const sea = new THREE.CircleGeometry(2600, 48).rotateX(-Math.PI / 2)
    const relief = new THREE.Mesh(land, new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment }))
    const water = new THREE.Mesh(sea, new THREE.ShaderMaterial({ uniforms, vertexShader: seaVertex, fragmentShader: seaFragment }))
    this.sky = new THREE.Mesh(this.screen.geometry, new THREE.ShaderMaterial({ uniforms: { ...light.uniforms, noise: { value: noise }, unproject: { value: new THREE.Matrix4() } }, vertexShader: skyVertex, fragmentShader: skyFragment, depthWrite: false, depthFunc: THREE.LessEqualDepth }))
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
