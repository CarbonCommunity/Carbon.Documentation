import * as THREE from 'three'

const NOISE = /* glsl */ `
varying vec2 vUv;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// Repeats every 'size' cells, so the picture has no seam.
float noise(vec2 p, float size) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash12(mod(i, size));
  float b = hash12(mod(i + vec2(1.0, 0.0), size));
  float c = hash12(mod(i + vec2(0.0, 1.0), size));
  float d = hash12(mod(i + vec2(1.0, 1.0), size));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float layers(vec2 uv, float size, float fall) {
  float v = 0.0;
  float a = 1.0;
  float total = 0.0;
  for (int i = 0; i < 6; i++) {
    v += a * noise(uv * size + float(i) * 7.0, size);
    total += a;
    size *= 2.0;
    a *= fall;
  }
  return v / total;
}
`

/** Wide cloud shapes in red, finer ones in green. */
export const CLOUD_NOISE = 'gl_FragColor = vec4(layers(vUv, 4.0, 0.5), layers(vUv, 6.0, 0.62), 0.0, 1.0);'

/** Water: the slope of its ripples in red and green, blotches for foam in blue. */
export const RIPPLE_NOISE = /* glsl */ `
  const float e = 1.0 / 512.0;
  // Longer one way than the other, like wind on water.
  #define RIPPLE(p) (layers((p) * vec2(1.0, 2.0), 8.0, 0.48) + 0.35 * layers((p).yx * vec2(1.0, 3.0) + 0.3, 8.0, 0.45))
  float h = RIPPLE(vUv);
  vec2 slope = vec2(RIPPLE(vUv + vec2(e, 0.0)) - h, RIPPLE(vUv + vec2(0.0, e)) - h) * 26.0;
  gl_FragColor = vec4(slope, layers(vUv, 7.0, 0.65), 1.0);`

/** Draws noise that repeats without a seam, once, so shaders can look it up instead of working it out. */
export function drawNoise(renderer: THREE.WebGLRenderer, body: string, size = 512) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false,
    type: THREE.HalfFloatType,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
    anisotropy: 4,
  })
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${NOISE}\nvoid main() {\n${body}\n}`,
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  renderer.setRenderTarget(target)
  renderer.render(quad, new THREE.OrthographicCamera())
  renderer.setRenderTarget(null)
  quad.geometry.dispose()
  material.dispose()
  return target
}
