import * as THREE from 'three'
import { SKY } from './ground'
import { LIT, type Light } from './light'

/** The clouds are drawn in a picture this much smaller than the screen: they are soft anyway. */
const COARSE = 3
/** How thick their layer is. */
const DEEP = 9
/** How far they drift in a second. */
const WIND = [0.55, 0.22]
/** Wide around the island there are clouds, and over it only their shadows. */
const CLEAR = [52, 92]

const FULL = 'varying vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const shape = /* glsl */ `
uniform sampler2D noise; uniform vec2 drift;
/** How far inside a cloud a place is, seen from above. Repeats like the picture its shadows are in. */
float fieldAt(vec2 at) {
  vec2 uv = (at - drift) / ${SKY}.0;
  return (textureLod(noise, uv * 2.0, 2.0).r * 0.6 + textureLod(noise, uv * 5.0 + 0.3, 2.0).a * 0.4 - 0.605) * 7.0;
}`
const shadeFragment = `varying vec2 at; ${shape} void main() { gl_FragColor = vec4(smoothstep(0.0, 1.0, fieldAt((at - 0.5) * ${SKY}.0))); }`
const marchFragment = /* glsl */ `${LIT}${shape}
uniform mat4 unproject; uniform float level; varying vec2 at;
float bodyAt(vec3 p) {
  float high = (p.y - level) / ${DEEP}.0;
  float body = min(fieldAt(p.xz), 1.0) - abs(high - 0.22) * mix(4.5, 1.25, step(0.22, high));
  if (body < -0.35) return 0.0;
  vec2 a = p.xz - drift;
  body += (textureLod(noise, vec2(a.x + p.y * 1.7, a.y - p.y * 1.3) / 44.0, 0.0).r - 0.5) * 1.3;
  body += (textureLod(noise, vec2(a.y - p.y * 2.1, a.x + p.y * 0.9) / 15.0, 0.0).a - 0.5) * 0.6;
  return clamp(body, 0.0, 1.0);
}
void main() {
  gl_FragColor = vec4(0.0);
  vec4 end = unproject * vec4(at * 2.0 - 1.0, 1.0, 1.0);
  vec3 way = normalize(end.xyz / end.w - cameraPosition);
  way.y = abs(way.y) < 0.002 ? 0.002 : way.y;
  float a = (level - cameraPosition.y) / way.y;
  float b = (level + ${DEEP}.0 - cameraPosition.y) / way.y;
  float from = max(min(a, b), 0.0);
  float to = min(max(a, b), far * 3.0);
  if (to <= from) return;
  // Where this looks at the sea. Clouds between there and the camera would hide the island.
  float most = 0.52;
  if (way.y < 0.0) {
    vec2 sea = cameraPosition.xz - way.xz * cameraPosition.y / way.y;
    most *= smoothstep(${CLEAR[0]}.0, ${CLEAR[1]}.0, length(sea));
  }
  // At a flat angle the steps get too long for them.
  most *= (1.0 - smoothstep(far * 0.9, far * 1.8, from)) * smoothstep(0.03, 0.16, abs(way.y));
  if (most <= 0.0) return;
  float stride = (to - from) / 22.0;
  float t = from + stride * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float left = 1.0;
  float light = 0.0;
  for (int i = 0; i < 22; i++) {
    vec3 p = cameraPosition + way * t;
    float body = bodyAt(p);
    if (body > 0.0) {
      float before = bodyAt(p + toSun * 1.6) + bodyAt(p + toSun * 4.0) * 1.4;
      float passed = exp(-body * min(stride, 3.0) * 0.5);
      light += left * (1.0 - passed) * (exp(-before * 1.1) * 0.8 + 0.2);
      left *= passed;
    }
    t += stride;
  }
  float thick = 1.0 - left;
  if (thick < 0.004) return;
  float glow = 1.0 + pow(max(dot(way, toSun), 0.0), 6.0) * 1.6;
  vec3 color = sun * 0.42 * glow * light / thick + sky * 0.7;
  gl_FragColor = vec4(finish(color, cameraPosition + way * (from + to) * 0.5), 1.0) * thick * most;
}`

/** A few soft clouds far around the island, with a body and with their shadows on land and sea. */
export class Clouds {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  /** Their shadows from above, over more than the map. */
  readonly shade = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false, format: THREE.RedFormat })
  readonly level = { value: 26 }
  readonly unproject = { value: new THREE.Matrix4() }
  private readonly picture = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false })
  private readonly drift = { value: new THREE.Vector2() }
  private readonly march: THREE.ShaderMaterial
  private readonly shadows: THREE.ShaderMaterial
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly camera = new THREE.Camera()

  constructor(light: Light, noise: THREE.Texture) {
    this.shade.texture.wrapS = this.shade.texture.wrapT = THREE.RepeatWrapping
    const flat = { vertexShader: FULL, depthTest: false, depthWrite: false }
    const uniforms = { ...light.uniforms, noise: { value: noise }, drift: this.drift, level: this.level, unproject: this.unproject }
    this.march = new THREE.ShaderMaterial({ ...flat, uniforms, fragmentShader: marchFragment })
    this.shadows = new THREE.ShaderMaterial({ ...flat, uniforms, fragmentShader: shadeFragment })
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.march)
    this.quad.frustumCulled = false
    this.mesh = new THREE.Mesh(this.quad.geometry, new THREE.ShaderMaterial({ ...flat, uniforms: { picture: { value: this.picture.texture } }, fragmentShader: 'uniform sampler2D picture; varying vec2 at; void main() { gl_FragColor = texture2D(picture, at); }', transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }

  /** The shadows lie where the light goes through the middle of the layer. */
  update(renderer: THREE.WebGLRenderer, seconds: number, camera: THREE.Camera, toSun: THREE.Vector3) {
    const { drift, quad, shade, march, shadows } = this
    const back = (this.level.value + DEEP * 0.3) / Math.max(toSun.y, 0.3)
    drift.value.set(seconds * WIND[0] - toSun.x * back, seconds * WIND[1] - toSun.z * back)
    quad.material = shadows
    renderer.setRenderTarget(shade)
    renderer.render(quad, this.camera)
    drift.value.set(seconds * WIND[0], seconds * WIND[1])
    quad.material = march
    // What shaders get as the camera's place is that of the one that draws.
    this.camera.position.copy(camera.position)
    renderer.setRenderTarget(this.picture)
    renderer.render(quad, this.camera)
    renderer.setRenderTarget(null)
  }

  resize(width: number, height: number) {
    this.picture.setSize(Math.max(2, Math.ceil(width / COARSE)), Math.max(2, Math.ceil(height / COARSE)))
  }

  dispose() {
    for (const x of [this.quad.geometry, this.mesh.material, this.march, this.shadows, this.shade, this.picture]) x.dispose()
  }
}
