import * as THREE from 'three'
import { drawNoise } from './noise-texture'

/** The game's cloud layer (m over the sea), which bends down to the horizon over a small planet. */
const BASE = 1500
const TOP = 4000
const PLANET = 60000
/** Everything about the clouds repeats after this far (m), so what they shade can be worked out once. */
const TILE = 12000
/** Wind (m/s, three.js world). */
const WIND = [7, 3]
const STEPS = 110
/** Each frame marches one of every 4 pixels of a picture half the screen's size, and keeps the rest. */
const PATTERN = [
  [0, 0],
  [1, 1],
  [1, 0],
  [0, 1],
]

/** What the clouds leave of the sun (of 1), at most and in the middle of a thick one. */
const SHADE = 0.62

const SHADOW = { x: 0, y: 0, z: 0, w: 0 }
const SHADE_SIZE = 512
const shadeTexture = new THREE.DataTexture(new Uint8Array(SHADE_SIZE * SHADE_SIZE).fill(255), SHADE_SIZE, SHADE_SIZE, THREE.RedFormat)
shadeTexture.name = 'Cloud shadows'
shadeTexture.wrapS = shadeTexture.wrapT = THREE.RepeatWrapping
shadeTexture.magFilter = THREE.LinearFilter
shadeTexture.minFilter = THREE.LinearMipmapLinearFilter
shadeTexture.generateMipmaps = true
shadeTexture.anisotropy = 4
shadeTexture.needsUpdate = true
// Uniforms are cloned per material: this way all of them keep the one texture.
shadeTexture.clone = () => shadeTexture

/** For every lit material: where the shadows of the clouds lie (x, y: how far they are pushed, z: 1 / tile, w: strength). */
export const CLOUD_SHADOW_UNIFORMS = { cloudShadow: { value: SHADOW }, tCloudShadow: { value: shadeTexture } }

export const CLOUD_SHADOW_PARS = /* glsl */ `
uniform vec4 cloudShadow;
uniform sampler2D tCloudShadow;
/** What the clouds let through of the sun. at is in three.js's world. */
float cloudLight( vec3 at ) {
	if ( cloudShadow.w <= 0.0 ) return 1.0;
	vec2 uv = ( at.xz + cloudShadow.xy ) * cloudShadow.z;
	// The slopes of uv are smooth even where the surface isn't, so the picture's smaller versions do from afar.
	return 1.0 - cloudShadow.w * ( 1.0 - texture2D( tCloudShadow, uv ).r );
}
`

/** Puffs: cells of three sizes in red, finer ones in green. Repeats in all directions. */
const PUFFS = /* glsl */ `
uniform float slice;
varying vec2 vUv;
vec3 hash33(vec3 p) {
  vec3 q = fract(p * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}
float cells(vec3 at, float size) {
  vec3 p = at * size;
  vec3 i = floor(p);
  vec3 f = p - i;
  float nearest = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z);
    vec3 d = o + hash33(mod(i + o, size) + size * 3.0) - f;
    nearest = min(nearest, dot(d, d));
  }
  return 1.0 - sqrt(nearest);
}
void main() {
  vec3 p = vec3(vUv, slice);
  float a = cells(p, 4.0), b = cells(p, 8.0), c = cells(p, 16.0);
  gl_FragColor = vec4(a * 0.6 + b * 0.28 + c * 0.12, b * 0.55 + c * 0.45, 0.0, 1.0);
}`

const SHAPE = /* glsl */ `
uniform sampler2D tWeather;
uniform highp sampler3D tPuffs;
uniform float cover;

const float BASE = ${BASE.toFixed(1)};
const float DEEP = ${(TOP - BASE).toFixed(1)};
const float TILE = ${TILE.toFixed(1)};

// How far inside a cloud a place is, seen from above: under 0 there is none.
float cloudField(vec2 at) {
  vec2 uv = at / TILE;
  // Without the small bits, which would run down a cloud's sides as streaks: the puffs give it those.
  float wide = textureLod(tWeather, uv, 3.0).r;
  float heaps = textureLod(tWeather, uv * 2.0 + 0.31, 4.0).g;
  return (wide * 0.42 + heaps * 0.58 - 1.0 + cover) * 5.0;
}

// at rides with the wind, high is 0 at the layer's base and 1 at its top.
float cloudBody(vec3 at, float high, float field, bool isFine) {
  // Flat below, and the more there is of a cloud the taller it stands.
  float body = min(field, 1.0) - high * 1.25 - 0.1;
  float edge = min(1.0, high * 14.0);
  if (body < -0.3 || edge <= 0.0) return 0.0;
  vec3 p = vec3(at.x, at.y * 1.15, at.z) * (6.0 / TILE);
  float puffs = texture(tPuffs, p).r;
  body += (puffs - 0.52) * 0.8;
  if (body <= 0.0) return 0.0;
  if (isFine) {
    float fine = texture(tPuffs, p * 5.0).g;
    // Wisps below, knobs above.
    body -= (1.0 - mix(1.0 - fine, fine, clamp(high * 8.0, 0.0, 1.0))) * 0.32 * (1.0 - smoothstep(0.0, 0.6, body));
  }
  return clamp(body * 2.6, 0.0, 1.0) * edge;
}`

/** What the sun loses on its way down, once for the whole repeating sky. */
const SHADE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
${SHAPE}
void main() {
  vec2 at = vUv * TILE;
  float field = cloudField(at);
  float sum = 0.0;
  for (int i = 0; i < 24; i++) {
    float high = (float(i) + 0.5) / 24.0;
    sum += cloudBody(vec3(at.x, high * DEEP, at.y), high, field, false);
  }
  gl_FragColor = vec4(exp(-sum * 0.9), 0.0, 0.0, 1.0);
}`

const MARCH_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform mat4 invProjection;
uniform mat4 cameraWorld;
uniform vec2 offset; // of the pixel marched this frame
uniform vec2 drift;
uniform vec3 lightDir;
uniform vec3 lightColor;
uniform vec3 skyLight;
uniform vec3 groundLight;
uniform vec3 hazeColor;
uniform float frame;
uniform float opening; // 1 up among the clouds, which then keep clear of the camera
uniform sampler2D tDepth;
uniform float canSkip;
uniform float farDepth;
${SHAPE}
const float PLANET = ${PLANET.toFixed(1)};
const float SIGMA = 0.012;

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
float phase(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
}
// Where a ray from height y meets the sphere this high over the sea: x going in, y coming out.
vec2 shell(float y, float up, float high) {
  float r = PLANET + y;
  float b = r * up;
  float h = b * b - (r - PLANET - high) * (r + PLANET + high);
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

void main() {
  vec2 uv = vUv + offset;
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (canSkip > 0.5) {
    // Behind buildings, hills and trees there is nothing to work out.
    bool isOpen = false;
    for (int y = -1; y <= 1 && !isOpen; y++) for (int x = -1; x <= 1; x++) {
      if (texture2D(tDepth, vUv + vec2(x, y) * vec2(0.012, 0.02)).r == farDepth) { isOpen = true; break; }
    }
    if (!isOpen) {
      // Not known, which is not the same as clear.
      gl_FragColor.a = 2.0;
      return;
    }
  }
  vec4 mid = invProjection * vec4(uv * 2.0 - 1.0, 0.5, 1.0);
  vec3 rd = normalize(mat3(cameraWorld) * (mid.xyz / mid.w));
  if (rd.y < -0.06) return;
  vec3 ro = cameraPosition;
  vec2 low = shell(ro.y, rd.y, BASE);
  vec2 top = shell(ro.y, rd.y, BASE + DEEP);
  float from, to;
  if (ro.y < BASE) {
    from = low.y;
    to = top.y;
  } else if (ro.y < BASE + DEEP) {
    from = 0.0;
    to = low.x > 0.0 ? low.x : top.y;
  } else {
    from = top.x;
    to = low.x > 0.0 ? low.x : top.y;
  }
  if (to <= max(from, 0.0)) return;
  from = max(from, 0.0);
  to = min(to, from + 16000.0);

  float c = dot(rd, lightDir);
  // Much light goes straight on, some comes back, and what bounced often enough goes everywhere.
  float straight = mix(phase(c, 0.75), phase(c, -0.2), 0.45);
  float bounced = mix(phase(c, 0.3), 1.0, 0.5);
  // Long strides through clear air, short ones from just before a cloud on.
  float wide = clamp((to - from) / 56.0, 60.0, 200.0);
  float narrow = wide * 0.3;
  float stride = wide;
  float t = from + narrow * ign(gl_FragCoord.xy + frame * 5.588238);
  int clear = 0;
  vec3 light = vec3(0.0);
  float left = 1.0;
  float distance = 0.0;
  float weight = 0.0;
  for (int i = 0; i < STEPS; i++) {
    if (t > to || left < 0.015) break;
    vec3 p = ro + rd * t;
    vec2 aside = p.xz - ro.xz;
    // Height over the curved sea.
    float over = p.y + dot(aside, aside) / (2.0 * (PLANET + p.y));
    float high = (over - BASE) / DEEP;
    vec3 at = vec3(p.x + drift.x, over - BASE, p.z + drift.y);
    float field = cloudField(at.xz);
    if (field < -0.2) {
      stride = wide;
      t += wide;
      continue;
    }
    if (stride == wide) {
      if (cloudBody(at, high, field, false) > 0.0) {
        stride = narrow;
        clear = 0;
        t = max(t - wide + narrow, from);
        continue;
      }
      t += wide;
      continue;
    }
    float density = cloudBody(at, high, field, true);
    density *= mix(1.0, smoothstep(1500.0, 5000.0, t), opening);
    clear = density > 0.002 ? 0 : clear + 1;
    if (clear > 5) stride = wide;
    if (density > 0.002) {
      // How much cloud there is towards the sun.
      float depth = 0.0;
      float reach = 45.0;
      float along = 0.0;
      for (int k = 0; k < 5; k++) {
        vec3 q = at + lightDir * (along + reach * 0.5);
        float up = q.y / DEEP;
        if (up < 1.0 && up > 0.0) depth += cloudBody(q, up, cloudField(q.xz), k < 2) * reach;
        along += reach;
        reach *= 1.9;
      }
      depth *= SIGMA;
      float direct = exp(-depth) * straight + 0.55 * exp(-depth * 0.28) * bounced + 0.18 * exp(-depth * 0.07);
      float open = clamp(high * 1.6 + 0.25, 0.0, 1.0);
      vec3 glow = lightColor * direct + mix(groundLight, skyLight, open) * (0.55 + 0.45 * open);
      float passed = exp(-density * SIGMA * stride);
      light += left * (1.0 - passed) * glow;
      distance += left * (1.0 - passed) * t;
      weight += left * (1.0 - passed);
      left *= passed;
    }
    t += stride;
  }
  if (weight > 0.0) {
    // Far ones sink into the haze.
    float haze = 1.0 - exp(-pow(distance / weight / 15000.0, 1.6));
    light = mix(light, hazeColor * weight, haze * 0.85);
    float faint = 1.0 - smoothstep(0.75, 1.0, haze);
    light *= faint;
    left = mix(1.0, left, faint);
  }
  gl_FragColor = vec4(light, left);
}`

/** Fits the pixels marched this frame in among those of the last ones, moved to where they are now. */
const RESOLVE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMarch;
uniform sampler2D tHistory;
uniform mat4 invProjection;
uniform mat4 cameraWorld;
uniform mat4 lastWorldToClip;
uniform vec2 offset;
uniform vec2 texel; // of the march
uniform vec2 pixel; // which of 4 was marched
uniform float keep;
uniform float doubt; // how little the last picture still says
void main() {
  vec2 at = vUv - offset;
  vec4 now = texture2D(tMarch, at);
  if (now.a > 1.001) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 2.0);
    return;
  }
  vec4 sum = vec4(0.0), squares = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec4 s = texture2D(tMarch, at + vec2(x, y) * texel);
    sum += s;
    squares += s * s;
  }
  vec4 mean = sum / 9.0;
  vec4 spread = sqrt(max(squares / 9.0 - mean * mean, 0.0)) * 1.6 + 0.03;
  vec4 mid = invProjection * vec4(vUv * 2.0 - 1.0, 0.5, 1.0);
  vec3 rd = normalize(mat3(cameraWorld) * (mid.xyz / mid.w));
  // About as far as the clouds are that way.
  float far = clamp((${(BASE + 500).toFixed(1)} - cameraPosition.y) / max(rd.y + 0.12, 0.05), 1500.0, 15000.0);
  vec4 clip = lastWorldToClip * vec4(cameraPosition + rd * far, 1.0);
  vec2 uv = clip.xy / max(clip.w, 1e-4) * 0.5 + 0.5;
  if (keep == 0.0 || clip.w <= 0.0 || uv != clamp(uv, 0.0, 1.0)) {
    gl_FragColor = now;
    return;
  }
  vec4 before = texture2D(tHistory, uv);
  if (before.a > 1.001) {
    gl_FragColor = now;
    return;
  }
  // What doesn't fit in with what is there now moves towards it, light and cover alike: edges would get lines otherwise.
  vec4 off = abs(before - mean) / spread;
  float most = max(max(off.r, off.g), max(off.b, off.a));
  before = mix(before, mix(mean, before, 1.0 / max(most, 1.0)), doubt);
  bool isFresh = mod(floor(gl_FragCoord.xy), 2.0) == pixel;
  gl_FragColor = mix(before, now, isFresh ? 0.1 : mix(0.004, 0.04, doubt));
}`

const VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }'

const PUFF_SIZE = 128

function picture() {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  target.texture.generateMipmaps = false
  return target
}

export interface CloudLight {
  /** Towards the sun or the moon, three.js world. */
  direction: THREE.Vector3
  color: THREE.Color
  sky: THREE.Color
  ground: THREE.Color
  haze: THREE.Color
}

/**
 * Clouds with a body, marched through before the scene is drawn. The sky's shader lays the picture over itself, so
 * whatever stands in front covers them, and they never cover the map.
 */
export class VolumetricClouds {
  private readonly weather: THREE.WebGLRenderTarget
  private readonly puffs = new THREE.WebGL3DRenderTarget(PUFF_SIZE, PUFF_SIZE, PUFF_SIZE, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  private readonly marched = picture()
  private pictures = [picture(), picture()]
  private readonly march: THREE.ShaderMaterial
  private readonly resolve: THREE.ShaderMaterial
  private readonly quad = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly lastWorldToClip = new THREE.Matrix4()
  private readonly lastForward = new THREE.Vector3()
  private readonly forward = new THREE.Vector3()
  private readonly lastPosition = new THREE.Vector3()
  private readonly lastLight = new THREE.Vector3()
  private hasHistory = false
  private frame = 0

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { geometry } = this.quad
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.quad.frustumCulled = false
    this.weather = drawNoise(renderer, 'gl_FragColor = vec4(layers(vUv, 5.0, 0.42), layers(vUv + 0.17, 7.0, 0.45), 0.0, 1.0);')
    this.puffs.texture.wrapR = THREE.RepeatWrapping
    const shape = { tWeather: { value: this.weather.texture }, tPuffs: { value: this.puffs.texture }, cover: { value: 0.475 } }
    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, defines: { STEPS }, depthTest: false, depthWrite: false, toneMapped: false })

    const puff = material(PUFFS, { slice: { value: 0 } })
    for (let i = 0; i < PUFF_SIZE; i++) {
      puff.uniforms.slice.value = (i + 0.5) / PUFF_SIZE
      this.draw(puff, this.puffs, i)
    }
    const shade = material(SHADE_FRAGMENT, shape)
    const shadeTarget = new THREE.WebGLRenderTarget(SHADE_SIZE, SHADE_SIZE, { depthBuffer: false })
    this.draw(shade, shadeTarget)
    renderer.setRenderTarget(null)
    puff.dispose()
    shade.dispose()
    const pixels = new Uint8Array(SHADE_SIZE * SHADE_SIZE * 4)
    renderer
      .readRenderTargetPixelsAsync(shadeTarget, 0, 0, SHADE_SIZE, SHADE_SIZE, pixels)
      .then(() => {
        const data = shadeTexture.image.data as Uint8Array
        for (let i = 0; i < data.length; i++) {
          data[i] = pixels[i * 4]
        }
        shadeTexture.needsUpdate = true
      })
      // Then they cast none.
      .catch(() => {})
      .finally(() => shadeTarget.dispose())

    const view = { invProjection: { value: new THREE.Matrix4() }, cameraWorld: { value: new THREE.Matrix4() }, offset: { value: new THREE.Vector2() } }
    this.march = material(MARCH_FRAGMENT, {
      ...shape,
      ...view,
      drift: { value: new THREE.Vector2() },
      lightDir: { value: new THREE.Vector3(0, 1, 0) },
      lightColor: { value: new THREE.Color() },
      skyLight: { value: new THREE.Color() },
      groundLight: { value: new THREE.Color() },
      hazeColor: { value: new THREE.Color() },
      frame: { value: 0 },
      opening: { value: 0 },
      tDepth: { value: null },
      canSkip: { value: 0 },
      farDepth: { value: 0 },
    })
    this.resolve = material(RESOLVE_FRAGMENT, {
      ...view,
      tMarch: { value: this.marched.texture },
      tHistory: { value: null },
      lastWorldToClip: { value: this.lastWorldToClip },
      texel: { value: new THREE.Vector2() },
      pixel: { value: new THREE.Vector2() },
      keep: { value: 0 },
      doubt: { value: 0 },
    })
  }

  /** The clouds as the camera sees them: their light, and in alpha what they let through. */
  get texture() {
    return this.pictures[0].texture
  }

  /** Their shadows' place and strength. They fade with a low sun, which shines in under the clouds. */
  static castShadows(isOn: boolean, light: THREE.Vector3, time: number) {
    const up = Math.max(light.y, 0.2)
    SHADOW.x = (light.x / up) * BASE + time * WIND[0]
    SHADOW.y = (light.z / up) * BASE + time * WIND[1]
    SHADOW.z = 1 / TILE
    SHADOW.w = isOn ? SHADE * THREE.MathUtils.smoothstep(light.y, 0.02, 0.25) : 0
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | THREE.WebGL3DRenderTarget, layer = 0) {
    this.quad.material = material
    this.renderer.setRenderTarget(target as THREE.WebGLRenderTarget, layer)
    this.renderer.render(this.quad, this.camera)
  }

  /** Before the scene is drawn. The depth is the last frame's, to leave out what stands before the sky. */
  update(camera: THREE.PerspectiveCamera, light: CloudLight, time: number, width: number, height: number, depth: THREE.Texture | null) {
    const w = Math.max(2, Math.ceil(width / 4))
    const h = Math.max(2, Math.ceil(height / 4))
    if (this.marched.width !== w || this.marched.height !== h) {
      this.marched.setSize(w, h)
      this.pictures.forEach((target) => target.setSize(w * 2, h * 2))
      this.hasHistory = false
    }
    this.frame = (this.frame + 1) % 64
    const m = this.march.uniforms
    const r = this.resolve.uniforms
    const [x, y] = PATTERN[this.frame % 4]
    m.invProjection.value.copy(camera.projectionMatrixInverse)
    m.cameraWorld.value.copy(camera.matrixWorld)
    m.offset.value.set((x - 0.5) / (w * 2), (y - 0.5) / (h * 2))
    m.drift.value.set(time * WIND[0], time * WIND[1])
    m.lightDir.value.copy(light.direction)
    m.lightColor.value.copy(light.color)
    m.skyLight.value.copy(light.sky)
    m.groundLight.value.copy(light.ground)
    m.hazeColor.value.copy(light.haze)
    m.frame.value = this.frame
    m.opening.value = THREE.MathUtils.smoothstep(camera.position.y, BASE - 900, BASE - 200)
    // While the view turns quickly, what was covered a frame ago may not be anymore.
    camera.getWorldDirection(this.forward)
    m.canSkip.value = depth && this.hasHistory && this.forward.dot(this.lastForward) > 0.9999 ? 1 : 0
    this.lastForward.copy(this.forward)
    m.tDepth.value = depth
    m.farDepth.value = camera.reversedDepth ? 0 : 1
    // What shaders get as the camera's place is that of the one that draws.
    this.camera.position.copy(camera.position)
    this.draw(this.march, this.marched)

    const [last, next] = this.pictures
    r.tHistory.value = last.texture
    r.texel.value.set(1 / w, 1 / h)
    r.pixel.value.set(x, y)
    r.keep.value = this.hasHistory ? 1 : 0
    // The clouds hardly change: only a long way flown at once, or another hour, makes the last picture wrong.
    const isRelit = this.lastLight.dot(light.direction) < 0.99999
    r.doubt.value = isRelit ? 1 : THREE.MathUtils.smoothstep(camera.position.distanceTo(this.lastPosition), 4, 40)
    this.lastLight.copy(light.direction)
    this.lastPosition.copy(camera.position)
    this.draw(this.resolve, next)
    this.pictures = [next, last]
    this.hasHistory = true
    this.lastWorldToClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.renderer.setRenderTarget(null)
  }

  /** What was drawn doesn't fit the view anymore, like after a while without clouds. */
  forget() {
    this.hasHistory = false
  }

  dispose() {
    SHADOW.w = 0
    for (const target of [this.weather, this.puffs, this.marched, ...this.pictures]) {
      target.dispose()
    }
    this.march.dispose()
    this.resolve.dispose()
    this.quad.geometry.dispose()
  }
}
