import * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'

const MIDDLE = new THREE.Vector2()

/** Finds the exact place under the pointer, on whatever was drawn there, from the last frame's depth. */
export class DepthProbe {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false })
  private readonly material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: { tDepth: { value: null as THREE.Texture | null }, at: { value: new THREE.Vector2() } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform highp sampler2D tDepth;
uniform vec2 at;
out vec4 color;
void main() { color = vec4(texelFetch(tDepth, ivec2(at * vec2(textureSize(tDepth, 0))), 0).r, 0.0, 0.0, 1.0); }`,
  })
  private readonly quad = new THREE.Scene()
  private readonly spot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) })
  private readonly eye = new THREE.PerspectiveCamera()
  private readonly camera = new THREE.OrthographicCamera()
  private readonly out = new Float32Array(4)
  private readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)

  constructor(private readonly scene: MapScene) {
    this.mesh.frustumCulled = false
    this.quad.add(this.mesh)
  }

  /** In the scene's own space. Null for the sky. */
  at(ndc: THREE.Vector2): THREE.Vector3 | null {
    const { camera, depthTexture } = this.scene
    return this.read(depthTexture, ndc, camera)
  }

  /** The same, on the land, roads and objects alone, drawn once more for just that pixel. */
  surfaceAt(ndc: THREE.Vector2): THREE.Vector3 | null {
    const { width, height } = this.scene.renderer.domElement
    this.eye.copy(this.scene.camera)
    this.eye.setViewOffset(width, height, (ndc.x * 0.5 + 0.5) * width - 0.5, (0.5 - ndc.y * 0.5) * height - 0.5, 1, 1)
    this.eye.updateMatrixWorld()
    this.scene.drawSurfaces(this.spot, this.eye)
    return this.read(this.spot.depthTexture!, MIDDLE, this.eye)
  }

  private read(depths: THREE.Texture, ndc: THREE.Vector2, camera: THREE.PerspectiveCamera) {
    const { renderer } = this.scene
    this.material.uniforms.tDepth.value = depths
    this.material.uniforms.at.value.set(Math.min(0.99999, ndc.x * 0.5 + 0.5), Math.min(0.99999, ndc.y * 0.5 + 0.5))
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.quad, this.camera)
    renderer.readRenderTargetPixels(this.target, 0, 0, 1, 1, this.out)
    renderer.setRenderTarget(before)
    const [depth] = this.out
    const isReversed = camera.reversedDepth
    if (isReversed ? depth <= 0 : depth >= 1) return null
    return new THREE.Vector3(ndc.x, ndc.y, isReversed ? depth : depth * 2 - 1).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld)
  }

  dispose() {
    this.target.dispose()
    this.spot.depthTexture?.dispose()
    this.spot.dispose()
    this.material.dispose()
    this.mesh.geometry.dispose()
  }
}
