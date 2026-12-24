import * as THREE from 'three'
import { SHADOW_TILES_GLSL } from './shadow-tiles'
import { TemporalSmoothing } from './temporal-smoothing'
import { EXPOSURE, type Grading, GRADING_GLSL } from './grading'
import { TERRAIN_GLSL } from './terrain-renderer'

/** What the volumetric pass needs from the sky each frame (all three.js world space, linear colours). */
/** Mist between trees thins out over this many metres. */
const MIST_HEIGHT = 9
/** What colour it gives the light from the sky, and the density from which on it is all of that. */
const MIST_COLOR = [1.1, 1.0, 0.84] as const
const MIST_FULL = 0.004

export interface VolumetricInput {
  /** Towards the light (sun by day, moon by night). */
  sunDirection: THREE.Vector3
  /** Light colour times intensity. */
  sunColor: THREE.Color
  /** Sky light the haze picks up from every side: the fog colour. */
  ambient: THREE.Color
  /** Biome multipliers on the overall haze and on the ground fog. */
  distanceFactor: number
  heightFactor: number
  /** Mist between the trees, per metre at the ground. */
  mist: number
  /** The sun's shadow map (null without shadows): the haze is shadowed where the scene is. */
  shadow: THREE.LightShadow | null
  /** The biome's look. */
  grading: Grading
}

export interface PostSettings {
  /** Shaded corners, bloom, sharpening and Rust's colour grading. Off leaves plain ACES tone mapping. */
  enabled: boolean
  volumetric: boolean
  /** Smooths edges over several frames. */
  temporal: boolean
  /** Fog strength multiplier (0 turns the pass off). */
  fog: number
}

const FOG_STEPS = 28
/** How far from the camera the haze is ray marched; past this the materials' own fog carries on. */
const FOG_RANGE = 320
const BLOOM_LEVELS = 5
/** The glow around what is bright, from the volume the game always has on (main_base). Its light levels are the ones after EXPOSURE. The dirt on the game's lens isn't drawn, only the quarter more light it gives. */
const BLOOM = { strength: (2 ** (0.15 / 10) - 1) * 1.25, threshold: 1.5 / EXPOSURE, knee: 0.75 / EXPOSURE, most: 15 / EXPOSURE }
const OCCLUSION_SAMPLES = 10
const CONTACT_STEPS = 9

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

/**
 * Single scattering through a thin medium: a little haze everywhere plus fog that pools near the
 * ground around the camera, lit by the sun where the shadow map says it reaches (so light shafts
 * through trees and between buildings) and by the sky everywhere. Writes in-scattered light and
 * transmittance; the composite applies them as `scene * T + L`.
 */
const FOG_FRAGMENT = /* glsl */ `
${TERRAIN_GLSL}
uniform float hasTerrain;
uniform float oceanLevel;
uniform sampler2D tDepth;
uniform sampler2DShadow tShadow;
uniform mat4 shadowMatrix;
uniform mat4 invProjection;
uniform mat4 cameraWorld;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 ambient;
/** x: ground height without terrain, y: falloff per metre, z: extra density at the ground, w: density everywhere. */
uniform vec4 medium;
/** Mist between trees: density at the ground, and falloff per metre. */
uniform vec2 mist;
uniform float range;
uniform float anisotropy;
uniform float useShadow;
uniform float reversed;
varying vec2 vUv;
${SHADOW_TILES_GLSL}
const float PI = 3.141592653589793;

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float phaseHG(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
}

void main() {
  float depth = texture2D(tDepth, vUv).r;
  bool sky = reversed > 0.5 ? depth <= 0.0 : depth >= 1.0;
  vec2 ndc = vUv * 2.0 - 1.0;
  // Direction from an arbitrary point along the pixel's ray, distance from the depth buffer.
  vec4 mid = invProjection * vec4(ndc, reversed > 0.5 ? 0.5 : 0.0, 1.0);
  vec3 dirView = normalize(mid.xyz / mid.w);
  float dist = range;
  if (!sky) {
    vec4 p = invProjection * vec4(ndc, reversed > 0.5 ? depth : depth * 2.0 - 1.0, 1.0);
    dist = min(length(p.xyz / p.w), range);
  }
  vec3 rd = normalize(mat3(cameraWorld) * dirView);
  vec3 ro = cameraPosition;

  float stepLen = dist / float(STEPS);
  // The same start every frame: the blur evens the pattern out, and changing it would flicker.
  float t = stepLen * ign(gl_FragCoord.xy);
  // Forward scattering towards the sun, normalised so isotropic scattering is 1.
  float c = dot(rd, sunDir);
  float phase = mix(phaseHG(c, anisotropy), 1.0, 0.5);
  vec3 light = vec3(0.0);
  float transmittance = 1.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    // Height above the ground (or the sea) right under this sample: the fog hugs valleys and
    // hills alike. Capped at ground level, so samples under the terrain never get denser.
    float ground = hasTerrain > 0.5 ? max(terrainHeight(vec2(p.x, -p.z)), oceanLevel) : medium.x;
    float h = max(p.y - ground, 0.0);
    float density = medium.w + medium.z * exp(-h * medium.y) + mist.x * exp(-h * mist.y);
    float visible = 1.0;
    if (useShadow > 0.5) {
      vec4 sc = shadowMatrix * vec4(p, 1.0);
      sc.xyz /= sc.w;
      if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) {
        visible = sunlight(tShadow, sc.xyz);
      }
    }
    vec3 scatter = sunColor * (phase * visible) + ambient;
    float extinction = exp(-density * stepLen);
    // Integrated over the step (energy conserving): S * (1 - e^-σΔ) for scattering albedo 1.
    light += transmittance * scatter * (1.0 - extinction);
    transmittance *= extinction;
    t += stepLen;
  }
  gl_FragColor = vec4(light, transmittance);
}`

/** How far away something is, and how much what is at another distance has to do with it. */
const APART_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform vec4 unproject;
float farAt(vec2 uv) { return min(unproject.w / max(texture2D(tDepth, uv).r + unproject.z, 1e-6), 1e5); }
float together(float a, float b) { return 1.0 / (1e-3 + max(abs(a - b) / min(a, b) - 0.02, 0.0) * 12.0); }
`

/** Evens out the pattern of the haze over 4x4 pixels, but not across edges: leaves would get a glow around them. */
const FOG_BLUR = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 texel;
varying vec2 vUv;
${APART_GLSL}
void main() {
  float here = farAt(vUv);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      vec2 uv = vUv + texel * vec2(float(x), float(y));
      float w = together(here, farAt(uv));
      sum += texture2D(tInput, uv) * w;
      total += w;
    }
  }
  gl_FragColor = sum / total;
}`

/** Scene with the haze applied, soft-thresholded and downsampled once: the first bloom level. */
const BLOOM_PREFILTER = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform vec2 texel;
uniform float threshold;
uniform float knee;
uniform float most;
varying vec2 vUv;
vec3 fetch(vec2 uv) {
  vec4 fog = texture2D(tFog, uv);
  // Clamped so the sun's disc and specular sparkles don't turn into flickering blobs.
  vec3 c = texture2D(tScene, uv).rgb * fog.a + fog.rgb;
  // One broken pixel would spread over everything around it.
  return any(isnan(c)) ? vec3(0.0) : min(c, vec3(most));
}
void main() {
  vec3 c = fetch(vUv) * 4.0;
  c += fetch(vUv + texel * vec2(-1.0, -1.0));
  c += fetch(vUv + texel * vec2(1.0, -1.0));
  c += fetch(vUv + texel * vec2(-1.0, 1.0));
  c += fetch(vUv + texel * vec2(1.0, 1.0));
  c /= 8.0;
  float bright = max(c.r, max(c.g, c.b));
  float soft = clamp(bright - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  c *= max(soft, bright - threshold) / max(bright, 1e-4);
  gl_FragColor = vec4(c, 1.0);
}`

/** Dual-filter downsample. */
const BLOOM_DOWN = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tInput, vUv).rgb * 4.0;
  c += texture2D(tInput, vUv + texel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tInput, vUv + texel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tInput, vUv + texel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tInput, vUv + texel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`

/** Dual-filter upsample of the level below, added to this level. */
const BLOOM_UP = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tCurrent;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tLow, vUv + texel * vec2(-2.0, 0.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(2.0, 0.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(0.0, -2.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(0.0, 2.0)).rgb;
  c += texture2D(tLow, vUv + texel * vec2(-1.0, -1.0)).rgb * 2.0;
  c += texture2D(tLow, vUv + texel * vec2(1.0, -1.0)).rgb * 2.0;
  c += texture2D(tLow, vUv + texel * vec2(-1.0, 1.0)).rgb * 2.0;
  c += texture2D(tLow, vUv + texel * vec2(1.0, 1.0)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tCurrent, vUv).rgb, 1.0);
}`

/**
 * How much of the sky each point can't see because of what stands right around it: corners, the ground under
 * bushes, the inside of a forest. Half resolution, blurred afterwards. Green carries the distance for that blur,
 * and blue the thin shadows of what is too small or too close for the shadow map, like blades of grass.
 */
const OCCLUSION_FRAGMENT = /* glsl */ `
uniform sampler2D tDepth;
uniform vec4 unproject; // x, y: view size at distance 1, z, w: depth to distance
uniform vec2 texel;
uniform float frame;
uniform vec3 sunView; // towards the sun, as the camera sees it, 0 without one
varying vec2 vUv;

float distanceAt(vec2 uv) {
  // Half resolution falls right between the picture's pixels: always the same one of them.
  float depth = texture2D(tDepth, uv + texel * 0.25).r;
  return min(abs(unproject.w) / max(abs(depth + unproject.z), 1e-7), 30000.0);
}
vec3 viewAt(vec2 uv) {
  float d = distanceAt(uv);
  return vec3((uv * 2.0 - 1.0) * unproject.xy * d, -d);
}
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec3 p = viewAt(vUv);
  float dist = -p.z;
  if (dist > 900.0) {
    gl_FragColor = vec4(1.0, dist, 0.0, 1.0);
    return;
  }
  // The flatter side of each pixel, so edges don't bend the normal.
  vec3 l = p - viewAt(vUv - vec2(texel.x, 0.0));
  vec3 r = viewAt(vUv + vec2(texel.x, 0.0)) - p;
  vec3 b = p - viewAt(vUv - vec2(0.0, texel.y));
  vec3 t = viewAt(vUv + vec2(0.0, texel.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));

  // Small corners close by, whole trees and buildings far off.
  float radius = clamp(dist * 0.07, 0.7, 7.0);
  vec2 reach = radius / (unproject.xy * 2.0 * dist);
  // Other directions each frame, which add up over time (see OCCLUSION_STEADY).
  vec2 seed = gl_FragCoord.xy + frame * 5.588238;
  float turn = ign(seed) * 6.2831853;
  float sum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float k = (float(i) + 0.5) / float(SAMPLES);
    float angle = turn + float(i) * 2.39996323;
    vec3 v = viewAt(vUv + vec2(cos(angle), sin(angle)) * reach * k) - p;
    float vv = dot(v, v);
    float near = max(1.0 - vv / (radius * radius), 0.0);
    sum += near * max(dot(v, n) - 0.015 * radius - 0.002 * dist, 0.0) / sqrt(vv + 1e-4);
  }
  float open = clamp(1.0 - sum * 2.6 / float(SAMPLES), 0.0, 1.0);

  // A short walk towards the sun: anything just in front of the way there is in the light.
  float contact = 0.0;
  float reachSun = clamp(dist * 0.05, 0.25, 1.6);
  if (dist < 120.0 && dot(sunView, sunView) > 0.0 && dot(n, sunView) > 0.0) {
    float start = ign(seed + 17.0);
    vec3 from = p + n * (0.012 + dist * 0.0025);
    for (int i = 0; i < CONTACT_STEPS; i++) {
      float k = (float(i) + start + 0.2) / float(CONTACT_STEPS);
      vec3 q = from + sunView * reachSun * k * k;
      if (q.z > -0.05) break;
      vec2 uv = q.xy / (-q.z * unproject.xy) * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
      float behind = -q.z - distanceAt(uv);
      if (behind > 0.006 + dist * 0.0015 && behind < 0.12 + reachSun * 0.3) {
        contact = 1.0 - 0.5 * k;
        break;
      }
    }
    contact *= 1.0 - smoothstep(60.0, 120.0, dist);
  }
  gl_FragColor = vec4(mix(open, 1.0, smoothstep(350.0, 900.0, dist)), dist, contact, 1.0);
}`

/**
 * Adds the last frames' shading to this one's, looked up where each point was on the screen back then, so
 * the few samples of one frame don't flicker as the camera or the grass moves.
 */
const OCCLUSION_STEADY = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tHistory;
uniform vec4 unproject;
uniform vec2 texel;
uniform mat4 cameraWorld;
uniform mat4 lastWorldToClip;
uniform float keep;
varying vec2 vUv;
void main() {
  vec3 now = texture2D(tInput, vUv).rgb;
  float dist = now.g;
  // What this frame says about the points around, at the same distance.
  vec2 sum = now.rb;
  float total = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec3 s = texture2D(tInput, vUv + vec2(x, y) * texel).rgb;
      float w = exp(-abs(s.g - dist) / (0.03 * dist + 0.05));
      sum += s.rb * w;
      total += w;
    }
  }
  vec2 around = sum / total;

  vec4 world = cameraWorld * vec4((vUv * 2.0 - 1.0) * unproject.xy * dist, -dist, 1.0);
  vec4 clip = lastWorldToClip * world;
  vec2 uv = clip.xy / max(clip.w, 1e-4) * 0.5 + 0.5;
  if (keep == 0.0 || clip.w < 0.05 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
    // Wasn't on the screen.
    gl_FragColor = vec4(around.x, dist, around.y, 1.0);
    return;
  }
  vec3 before = texture2D(tHistory, uv).rgb;
  // A blade that swayed out of the way leaves another distance behind. Some of it still counts, or grass would flicker.
  float same = exp(-max(abs(before.g - clip.w) - 0.02 * clip.w, 0.0) / (0.03 * clip.w + 0.1));
  float stay = keep * mix(0.55, 1.0, same) * step(0.02, same + step(clip.w, 25.0));
  gl_FragColor = vec4(mix(around.x, before.r, stay), dist, mix(around.y, before.b, stay), 1.0);
}`

/** 4 x 4 average over the pattern above, leaving out what is at another distance. */
const OCCLUSION_BLUR = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  float dist = texture2D(tInput, vUv).g;
  vec2 sum = vec2(0.0);
  float total = 0.0;
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec3 s = texture2D(tInput, vUv + (vec2(x, y) - 1.5) * texel).rgb;
      float w = exp(-abs(s.g - dist) / (0.03 * dist + 0.05)) + 1e-4;
      sum += s.rb * w;
      total += w;
    }
  }
  gl_FragColor = vec4(sum.x / total, dist, sum.y / total, 1.0);
}`

/** Haze, bloom, grading, tone mapping, vignette and sRGB output. */
const COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform sampler2D tBloom;
uniform sampler2D tOcclusion;
uniform float bloomStrength;
uniform float vignette;
uniform vec2 sharpness;
uniform vec2 texel;
/** The size of the haze in pixels, or 0 without any. */
uniform vec2 fogSize;
varying vec2 vUv;
${APART_GLSL}
${GRADING_GLSL}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

#ifdef GRADED
vec3 sharp(vec3 c) {
  vec3 n = texture2D(tScene, vUv + vec2(0.0, texel.y)).rgb;
  vec3 s = texture2D(tScene, vUv - vec2(0.0, texel.y)).rgb;
  vec3 e = texture2D(tScene, vUv + vec2(texel.x, 0.0)).rgb;
  vec3 w = texture2D(tScene, vUv - vec2(texel.x, 0.0)).rgb;
  vec3 low = min(c, min(min(n, s), min(e, w)));
  vec3 high = max(c, max(max(n, s), max(e, w)));
  // Never far past what is next to it, so edges don't get a line around them.
  vec3 room = (high - low) * sharpness.y;
  return clamp(c + (c - (n + s + e + w) * 0.25) * sharpness.x, max(low - room, 0.0), high + room);
}
#else
// ACES fitted (Stephen Hill), the same curve three.js uses.
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFitted(vec3 color) {
  const mat3 inputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = inputMat * color;
  color = RRTAndODTFit(color);
  return clamp(outputMat * color, 0.0, 1.0);
}
#endif

void main() {
  vec3 hdr = texture2D(tScene, vUv).rgb;
#ifdef GRADED
  hdr = sharp(hdr);
  // Only light from all around is kept out of corners. What the sun hits directly is brighter, and keeps more.
  vec3 around = texture2D(tOcclusion, vUv).rgb;
  float open = around.r;
  float lit = smoothstep(0.08, 0.7, dot(hdr, vec3(0.2126, 0.7152, 0.0722)));
  hdr *= mix(open, 1.0, lit * 0.6);
  // Where the shadow map already keeps the sun out there is little left to take.
  hdr *= 1.0 - around.b * mix(0.2, 0.72, smoothstep(0.02, 0.1, dot(hdr, vec3(0.2126, 0.7152, 0.0722))));
#endif
  if (fogSize.x > 0.0) {
    // It is half as large as the picture: each pixel goes by those at its own distance.
    vec2 at = vUv * fogSize - 0.5;
    vec2 part = fract(at);
    float here = farAt(vUv);
    vec4 fog = vec4(0.0);
    float total = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 corner = vec2(float(i & 1), float(i >> 1));
      vec2 uv = (floor(at) + corner + 0.5) / fogSize;
      vec2 share = mix(1.0 - part, part, corner) + 0.01;
      float w = share.x * share.y * together(here, farAt(uv));
      fog += texture2D(tFog, uv) * w;
      total += w;
    }
    fog /= total;
    hdr = hdr * fog.a + fog.rgb;
  }
#ifdef GRADED
  hdr += texture2D(tBloom, vUv).rgb * bloomStrength;
  vec2 v = abs(vUv - 0.5) * vignette;
  hdr *= pow(clamp(1.0 - dot(v, v), 0.0, 1.0), 5.0);
  vec3 color = graded(hdr);
#else
  vec3 color = toSRGB(acesFitted(hdr * exposure));
#endif
  // Dither against banding in the sky and fog gradients.
  color += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}`

function target(width: number, height: number) {
  const t = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  t.texture.generateMipmaps = false
  return t
}

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}) {
  return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false })
}

/**
 * The scene renders into a multisampled HDR target (linear, no tone mapping) with a depth texture;
 * this turns it into the final image: shaded corners and volumetric haze at half resolution, bloom, colour grading
 * and tone mapping.
 */
export class PostProcessing {
  /** What MapScene renders the scene into. */
  readonly sceneTarget: THREE.WebGLRenderTarget
  private readonly smoothing: TemporalSmoothing
  private readonly fogTarget = target(1, 1)
  private readonly fogBlurTarget = target(1, 1)
  private readonly occlusionTarget = target(1, 1)
  private readonly occlusionBlurTarget = target(1, 1)
  /** The shading so far, and the target the next frame's goes to. */
  private steadyTargets = [target(1, 1), target(1, 1)]
  private readonly steady: THREE.ShaderMaterial
  private readonly lastWorldToClip = new THREE.Matrix4()
  private hasHistory = false
  private readonly occlusion: THREE.ShaderMaterial
  private readonly occlusionBlur: THREE.ShaderMaterial
  private readonly bloomDown: THREE.WebGLRenderTarget[] = []
  private readonly bloomUp: THREE.WebGLRenderTarget[] = []
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly quadScene = new THREE.Scene()
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly fog: THREE.ShaderMaterial
  private readonly blur: THREE.ShaderMaterial
  private readonly prefilter: THREE.ShaderMaterial
  private readonly down: THREE.ShaderMaterial
  private readonly up: THREE.ShaderMaterial
  private readonly composite: THREE.ShaderMaterial
  /** A 1x1 "no haze" texture (L = 0, T = 1) for when the volumetric pass is off. */
  private readonly clearFog: THREE.DataTexture
  private readonly mistColor = new THREE.Color()
  /** Haze tuning: density everywhere and extra density at the ground (per metre), ground layer height. */
  hazeDensity = 0.000008
  groundFogDensity = 0.00035
  groundFogHeight = 4
  /** How much sun / sky light the haze scatters towards the camera. */
  sunScatter = 0.06
  skyScatter = 0.6
  /** Camera height above the ground where the fog starts to fade, and where it is gone. */
  fadeStart = 25
  fadeEnd = 150
  private width = 1
  private height = 1
  private fullWidth = 1
  private fullHeight = 1
  private frame = 0

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private settings: PostSettings
  ) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType)
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, depthTexture })
    this.sceneTarget.texture.generateMipmaps = false
    this.smoothing = new TemporalSmoothing(this.sceneTarget)
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloomDown.push(target(1, 1))
      this.bloomUp.push(target(1, 1))
    }
    this.clearFog = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    this.clearFog.needsUpdate = true

    this.fog = pass(
      FOG_FRAGMENT,
      {
        tDepth: { value: depthTexture },
        tShadow: { value: null },
        shadowMatrix: { value: new THREE.Matrix4() },
        invProjection: { value: new THREE.Matrix4() },
        cameraWorld: { value: new THREE.Matrix4() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Color() },
        ambient: { value: new THREE.Color() },
        medium: { value: new THREE.Vector4() },
        mist: { value: new THREE.Vector2() },
        range: { value: FOG_RANGE },
        anisotropy: { value: 0.5 },
        tTerrainHeight: { value: null },
        terrainHeightRes: { value: 1 },
        terrainRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        hasTerrain: { value: 0 },
        oceanLevel: { value: 0 },
        useShadow: { value: 0 },
        reversed: { value: 0 },
      },
      { STEPS: FOG_STEPS }
    )
    this.occlusion = pass(OCCLUSION_FRAGMENT, { tDepth: { value: depthTexture }, unproject: { value: new THREE.Vector4() }, texel: { value: new THREE.Vector2() }, frame: { value: 0 }, sunView: { value: new THREE.Vector3() } }, { SAMPLES: OCCLUSION_SAMPLES, CONTACT_STEPS })
    this.blur = pass(FOG_BLUR, { tInput: { value: this.fogTarget.texture }, texel: { value: new THREE.Vector2() }, tDepth: { value: depthTexture }, unproject: { value: this.occlusion.uniforms.unproject.value } })
    this.occlusionBlur = pass(OCCLUSION_BLUR, { tInput: { value: this.occlusionTarget.texture }, texel: { value: new THREE.Vector2() } })
    this.steady = pass(OCCLUSION_STEADY, {
      tInput: { value: this.occlusionTarget.texture },
      tHistory: { value: null },
      unproject: { value: this.occlusion.uniforms.unproject.value },
      texel: { value: this.occlusion.uniforms.texel.value },
      cameraWorld: { value: new THREE.Matrix4() },
      lastWorldToClip: { value: this.lastWorldToClip },
      keep: { value: 0 },
    })
    // Smoothing would mix distances at edges.
    this.occlusionTarget.texture.minFilter = this.occlusionTarget.texture.magFilter = THREE.NearestFilter
    this.prefilter = pass(BLOOM_PREFILTER, {
      tScene: { value: this.sceneTarget.texture },
      tFog: { value: this.fogBlurTarget.texture },
      texel: { value: new THREE.Vector2() },
      threshold: { value: BLOOM.threshold },
      knee: { value: BLOOM.knee },
      most: { value: BLOOM.most },
    })
    this.down = pass(BLOOM_DOWN, { tInput: { value: null }, texel: { value: new THREE.Vector2() } })
    this.up = pass(BLOOM_UP, { tLow: { value: null }, tCurrent: { value: null }, texel: { value: new THREE.Vector2() } })
    this.composite = pass(COMPOSITE_FRAGMENT, {
      tScene: { value: this.sceneTarget.texture },
      tFog: { value: this.fogBlurTarget.texture },
      tBloom: { value: this.bloomUp[0].texture },
      tOcclusion: { value: this.occlusionBlurTarget.texture },
      tCurve: { value: null },
      curveEnd: { value: 1 },
      bloomStrength: { value: 0 },
      exposure: { value: 1 },
      whiteBalance: { value: new THREE.Vector3(1, 1, 1) },
      contrast: { value: 1 },
      saturation: { value: 1 },
      lift: { value: new THREE.Vector3() },
      inverseGamma: { value: new THREE.Vector3(1, 1, 1) },
      vignette: { value: 0 },
      sharpness: { value: new THREE.Vector2() },
      texel: { value: new THREE.Vector2() },
      fogSize: { value: new THREE.Vector2() },
      tDepth: { value: depthTexture },
      unproject: { value: this.occlusion.uniforms.unproject.value },
    })

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.quad = new THREE.Mesh(geometry, this.composite)
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)
    this.applySettings()
  }

  /** The terrain heightmap (Unity space; three.js z is mirrored) the ground fog follows, or null. */
  setTerrain(terrain: { heightTexture: THREE.Texture; heightRes: number; position: number[]; size: number[]; oceanLevel: number } | null) {
    const u = this.fog.uniforms
    u.hasTerrain.value = terrain ? 1 : 0
    u.tTerrainHeight.value = terrain?.heightTexture ?? null
    if (terrain) {
      u.terrainHeightRes.value = terrain.heightRes
      u.terrainRect.value.set(terrain.position[0], terrain.position[2], terrain.size[0], terrain.size[2])
      u.oceanLevel.value = terrain.oceanLevel
    }
  }

  setSettings(settings: PostSettings) {
    this.settings = settings
    this.applySettings()
  }

  private applySettings() {
    const u = this.composite.uniforms
    const isGraded = this.settings.enabled
    if (isGraded !== 'GRADED' in this.composite.defines) {
      this.composite.defines = isGraded ? { GRADED: '' } : {}
      this.composite.needsUpdate = true
    }
    u.exposure.value = isGraded ? EXPOSURE : 1
    u.bloomStrength.value = BLOOM.strength
    u.vignette.value = 0.24
    // Smoothed over time the picture is a little softer, and has fewer jagged edges to make worse.
    if (this.settings.temporal) u.sharpness.value.set(0.6, 0.2)
    else u.sharpness.value.set(0.32, 0.12)
  }

  /** The size the scene is drawn at and that of the canvas, in pixels. */
  setSize(width: number, height: number, fullWidth: number, fullHeight: number) {
    this.width = width
    this.height = height
    if (this.fullWidth !== fullWidth || this.fullHeight !== fullHeight) this.hasHistory = false
    this.fullWidth = fullWidth
    this.fullHeight = fullHeight
    // A target only gives its depth the new size once it is drawn into. The clouds look at it before that, which would
    // make it at the old size again, and then nothing draws at all.
    Object.assign(this.sceneTarget.depthTexture!.image, { width, height })
    this.sceneTarget.setSize(width, height)
    this.smoothing.setSize(width, height, fullWidth, fullHeight)
    const hw = Math.max(1, Math.ceil(width / 2))
    const hh = Math.max(1, Math.ceil(height / 2))
    this.fogTarget.setSize(hw, hh)
    this.fogBlurTarget.setSize(hw, hh)
    this.occlusionTarget.setSize(hw, hh)
    this.occlusionBlurTarget.setSize(hw, hh)
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const w = Math.max(1, Math.ceil(width / 2 ** (i + 1)))
      const h = Math.max(1, Math.ceil(height / 2 ** (i + 1)))
      this.bloomDown[i].setSize(w, h)
      this.bloomUp[i].setSize(w, h)
    }
  }

  private draw(material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null) {
    this.quad.material = material
    this.renderer.setRenderTarget(output)
    this.renderer.render(this.quadScene, this.quadCamera)
  }

  /** Call right before the scene is rendered into sceneTarget. */
  begin(camera: THREE.PerspectiveCamera) {
    // The first time a camera draws, three.js may turn its depth around. That matrix is the one to keep.
    const isReady = camera.reversedDepth === this.renderer.capabilities.reversedDepthBuffer
    if (this.settings.temporal && isReady) this.smoothing.shift(camera)
  }

  /** Distance from depth: w / (depth + z), for normal and reversed depth alike. */
  private setUnproject(camera: THREE.PerspectiveCamera) {
    const p = camera.projectionMatrix.elements
    const [a, b] = [p[10], p[14]]
    const unproject: THREE.Vector4 = this.occlusion.uniforms.unproject.value
    if (camera.reversedDepth) unproject.set(1 / p[0], 1 / p[5], a, b)
    else unproject.set(1 / p[0], 1 / p[5], -(1 - a) / 2, b / 2)
  }

  /**
   * Call after the scene was rendered into sceneTarget: draws the finished frame to the canvas.
   * groundHeight is the ground (or sea) right under the camera.
   */
  render(camera: THREE.PerspectiveCamera, groundHeight: number, input: VolumetricInput) {
    this.frame = (this.frame + 1) % 64
    // What shaders get as the camera's place is that of the one that draws.
    this.quadCamera.position.copy(camera.position)
    const scene = this.smoothing.resolve(camera, (material, output) => this.draw(material, output)) ?? this.sceneTarget.texture
    this.composite.uniforms.tScene.value = this.prefilter.uniforms.tScene.value = scene
    // Smoothed over time it is as large as the canvas already.
    if (scene === this.sceneTarget.texture) this.composite.uniforms.texel.value.set(1 / this.width, 1 / this.height)
    else this.composite.uniforms.texel.value.set(1 / this.fullWidth, 1 / this.fullHeight)

    // Ground fog is for walking around and low flights: it fades out as the camera climbs, and the
    // pass is skipped altogether over the map.
    const height = camera.position.y - groundHeight
    const fade = (1 - THREE.MathUtils.smoothstep(height, this.fadeStart, this.fadeEnd)) * Math.max(0, this.settings.fog)
    const fogOn = this.settings.volumetric && fade > 0
    const fogTexture = fogOn ? this.fogBlurTarget.texture : this.clearFog
    this.composite.uniforms.tFog.value = fogTexture
    this.composite.uniforms.fogSize.value.set(fogOn ? this.fogTarget.width : 0, fogOn ? this.fogTarget.height : 0)
    this.setUnproject(camera)
    this.prefilter.uniforms.tFog.value = fogTexture
    if (fogOn) {
      const u = this.fog.uniforms
      u.invProjection.value.copy(camera.projectionMatrixInverse)
      u.cameraWorld.value.copy(camera.matrixWorld)
      u.reversed.value = camera.reversedDepth ? 1 : 0
      u.sunDir.value.copy(input.sunDirection)
      u.sunColor.value.copy(input.sunColor).multiplyScalar(this.sunScatter)
      const ambient: THREE.Color = u.ambient.value.copy(input.ambient).multiplyScalar(this.skyScatter)
      const light = ambient.r * 0.2126 + ambient.g * 0.7152 + ambient.b * 0.0722
      ambient.lerp(this.mistColor.setRGB(MIST_COLOR[0] * light, MIST_COLOR[1] * light, MIST_COLOR[2] * light), Math.min(1, input.mist / MIST_FULL))
      // A faint haze everywhere, thicker in a layer that hugs the ground around the camera.
      u.medium.value.set(groundHeight, 1 / this.groundFogHeight, this.groundFogDensity * input.heightFactor * fade, this.hazeDensity * input.distanceFactor * fade)
      u.mist.value.set(input.mist * fade, 1 / MIST_HEIGHT)
      const shadowTexture = input.shadow?.map?.depthTexture ?? null
      u.tShadow.value = shadowTexture
      u.useShadow.value = shadowTexture ? 1 : 0
      if (input.shadow) {
        u.shadowMatrix.value.copy(input.shadow.matrix)
      }
      this.draw(this.fog, this.fogTarget)
      this.blur.uniforms.texel.value.set(1 / this.fogTarget.width, 1 / this.fogTarget.height)
      this.draw(this.blur, this.fogBlurTarget)
    }

    if (this.settings.enabled) {
      const c = this.composite.uniforms
      const { grading } = input
      c.whiteBalance.value.copy(grading.whiteBalance)
      c.contrast.value = grading.contrast
      c.saturation.value = grading.saturation
      c.lift.value.copy(grading.lift)
      c.inverseGamma.value.copy(grading.inverseGamma)
      c.tCurve.value = grading.curve
      c.curveEnd.value = grading.curveEnd

      const o = this.occlusion.uniforms
      o.texel.value.set(1 / this.occlusionTarget.width, 1 / this.occlusionTarget.height)
      o.sunView.value.set(0, 0, 0)
      if (input.shadow && input.sunDirection.y > 0.05) {
        o.sunView.value.copy(input.sunDirection).transformDirection(camera.matrixWorldInverse)
      }
      o.frame.value = this.frame
      this.draw(this.occlusion, this.occlusionTarget)
      const [last, next] = this.steadyTargets
      // The last one keeps its size, as it still has what this one goes on from.
      next.setSize(this.occlusionTarget.width, this.occlusionTarget.height)
      const t = this.steady.uniforms
      t.tHistory.value = last.texture
      t.cameraWorld.value.copy(camera.matrixWorld)
      t.keep.value = this.hasHistory ? 0.93 : 0
      this.draw(this.steady, next)
      this.steadyTargets = [next, last]
      this.hasHistory = true
      this.lastWorldToClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      this.occlusionBlur.uniforms.tInput.value = next.texture
      this.occlusionBlur.uniforms.texel.value.copy(o.texel.value)
      this.draw(this.occlusionBlur, this.occlusionBlurTarget)

      this.prefilter.uniforms.texel.value.set(1 / this.width, 1 / this.height)
      this.draw(this.prefilter, this.bloomDown[0])
      for (let i = 1; i < BLOOM_LEVELS; i++) {
        const source = this.bloomDown[i - 1]
        this.down.uniforms.tInput.value = source.texture
        this.down.uniforms.texel.value.set(1 / source.width, 1 / source.height)
        this.draw(this.down, this.bloomDown[i])
      }
      // The smallest level seeds the chain: its "up" is itself.
      let low = this.bloomDown[BLOOM_LEVELS - 1]
      for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
        this.up.uniforms.tLow.value = low.texture
        this.up.uniforms.tCurrent.value = this.bloomDown[i].texture
        this.up.uniforms.texel.value.set(0.5 / low.width, 0.5 / low.height)
        this.draw(this.up, this.bloomUp[i])
        low = this.bloomUp[i]
      }
    }

    this.draw(this.composite, null)
    this.smoothing.restore(camera)
  }

  dispose() {
    this.smoothing.dispose()
    this.sceneTarget.depthTexture?.dispose()
    this.sceneTarget.dispose()
    this.fogTarget.dispose()
    this.fogBlurTarget.dispose()
    this.occlusionTarget.dispose()
    this.occlusionBlurTarget.dispose()
    this.steadyTargets.forEach((history) => history.dispose())
    for (const t of [...this.bloomDown, ...this.bloomUp]) {
      t.dispose()
    }
    for (const m of [this.fog, this.blur, this.occlusion, this.steady, this.occlusionBlur, this.prefilter, this.down, this.up, this.composite]) {
      m.dispose()
    }
    this.clearFog.dispose()
    this.quad.geometry.dispose()
  }
}
