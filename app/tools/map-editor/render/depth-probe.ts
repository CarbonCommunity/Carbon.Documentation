import * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'

const MIDDLE = new THREE.Vector2()
/** Pixels to each side that are looked at for something thin. */
const REACH = 3
const WIDE = REACH * 2 + 1

/** A place on what was drawn, and the point of the screen it is at. */
export interface Seen {
  ndc: THREE.Vector2
  /** Null for the sky. */
  point: THREE.Vector3 | null
}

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

  /** The pixels around a place, read at once. */
  private readonly block = new THREE.WebGLRenderTarget(WIDE, WIDE, { type: THREE.FloatType, depthBuffer: false })
  private readonly blockMaterial = this.material.clone()
  private readonly blockOut = new Float32Array(WIDE * WIDE * 4)
  private isReading = false

  constructor(private readonly scene: MapScene) {
    this.mesh.frustumCulled = false
    this.quad.add(this.mesh)
    this.blockMaterial.fragmentShader = `uniform highp sampler2D tDepth;
uniform vec2 at;
out vec4 color;
void main() {
  ivec2 size = textureSize(tDepth, 0);
  color = vec4(texelFetch(tDepth, clamp(ivec2(at * vec2(size)) + ivec2(gl_FragCoord.xy) - ${REACH}, ivec2(0), size - 1), 0).r, 0.0, 0.0, 1.0);
}`
  }

  /**
   * What is under a point of the screen, and then what is right next to it but much nearer: a cable or a pole
   * is easily missed by a pixel.
   */
  around(ndc: THREE.Vector2): Seen[] {
    const size = this.drawBlock(ndc)
    this.readNow(this.block, WIDE, this.blockOut)
    return this.seenIn(ndc, size)
  }

  /** The same without waiting for the graphics card. Null while it is still busy with the last one. */
  async aroundLater(ndc: THREE.Vector2): Promise<Seen[] | null> {
    if (this.isReading) return null
    this.isReading = true
    const at = ndc.clone()
    const { camera } = this.scene
    // The camera may be somewhere else by the time the answer is there.
    this.later.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
    this.later.matrixWorld.copy(camera.matrixWorld)
    try {
      const size = this.drawBlock(at)
      await this.readLater(this.block, WIDE, this.blockOut)
      return this.seenIn(at, size, this.later)
    } catch {
      return null
    } finally {
      this.isReading = false
    }
  }

  private readonly later = new THREE.PerspectiveCamera()

  private drawBlock(ndc: THREE.Vector2) {
    const { renderer, depthTexture } = this.scene
    const { image } = depthTexture as unknown as { image: { width: number; height: number } }
    this.blockMaterial.uniforms.tDepth.value = depthTexture
    this.blockMaterial.uniforms.at.value.set(Math.min(0.99999, ndc.x * 0.5 + 0.5), Math.min(0.99999, ndc.y * 0.5 + 0.5))
    this.mesh.material = this.blockMaterial
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.block)
    renderer.render(this.quad, this.camera)
    renderer.setRenderTarget(before)
    this.mesh.material = this.material
    return image
  }

  private seenIn(ndc: THREE.Vector2, size: { width: number; height: number }, camera: THREE.PerspectiveCamera = this.scene.camera): Seen[] {
    const isReversed = this.scene.camera.reversedDepth
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
    const pointAt = (x: number, y: number) => {
      const depth = this.blockOut[((y + REACH) * WIDE + x + REACH) * 4]
      const at = new THREE.Vector2(ndc.x + (x * 2) / size.width, ndc.y + (y * 2) / size.height)
      const isSky = isReversed ? depth <= 0 : depth >= 1
      return { ndc: at, point: isSky ? null : new THREE.Vector3(at.x, at.y, isReversed ? depth : depth * 2 - 1).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld) }
    }
    const middle = pointAt(0, 0)
    const far = middle.point?.distanceTo(eye) ?? Infinity
    let thin: Seen | null = null
    let best = far * 0.97 - 0.3
    for (let y = -REACH; y <= REACH; y++) {
      for (let x = -REACH; x <= REACH; x++) {
        if (x * x + y * y > REACH * REACH + 1) continue
        const seen = pointAt(x, y)
        const near = seen.point?.distanceTo(eye) ?? Infinity
        if (near >= best) continue
        best = near
        thin = seen
      }
    }
    return thin ? [middle, thin] : [middle]
  }

  /** What is under a point of the screen, of the land, roads and objects alone, drawn once more for just that pixel. */
  surfaceAt(ndc: THREE.Vector2): THREE.Vector3 | null {
    // The one that is still on its way was seen by the same eye.
    const before = this.eye.clone()
    this.drawSpot(ndc)
    const point = this.read(this.spot.depthTexture!, MIDDLE, this.eye)
    if (this.isAsked) this.eye.copy(before)
    return point
  }

  private drawSpot(ndc: THREE.Vector2) {
    const { width, height } = this.scene.renderer.domElement
    this.eye.copy(this.scene.camera)
    this.eye.setViewOffset(width, height, (ndc.x * 0.5 + 0.5) * width - 0.5, (0.5 - ndc.y * 0.5) * height - 0.5, 1, 1)
    this.eye.updateMatrixWorld()
    this.scene.drawSurfaces(this.spot, this.eye)
  }

  private soon: THREE.Vector3 | null = null
  private isAsked = false
  private readonly soonOut = new Float32Array(4)
  private readonly soonTarget = this.target.clone()

  /** That without waiting for the graphics card: what it said last, a frame or two ago. */
  surfaceSoon(ndc: THREE.Vector2): THREE.Vector3 | null {
    if (this.isAsked) return this.soon
    this.isAsked = true
    this.drawSpot(ndc)
    this.drawDepth(this.spot.depthTexture!, MIDDLE, this.soonTarget)
    this.readLater(this.soonTarget, 1, this.soonOut).then(
      () => (this.soon = this.placeAt(this.soonOut[0], MIDDLE, this.eye)),
      () => {}
    ).finally(() => (this.isAsked = false))
    return this.soon
  }

  private drawDepth(depths: THREE.Texture, ndc: THREE.Vector2, target: THREE.WebGLRenderTarget) {
    const { renderer } = this.scene
    this.material.uniforms.tDepth.value = depths
    this.material.uniforms.at.value.set(Math.min(0.99999, ndc.x * 0.5 + 0.5), Math.min(0.99999, ndc.y * 0.5 + 0.5))
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    renderer.render(this.quad, this.camera)
    renderer.setRenderTarget(before)
  }

  private read(depths: THREE.Texture, ndc: THREE.Vector2, camera: THREE.PerspectiveCamera) {
    this.drawDepth(depths, ndc, this.target)
    this.readNow(this.target, 1, this.out)
    return this.placeAt(this.out[0], ndc, camera)
  }

  private readonly pending: { sync: WebGLSync; buffer: WebGLBuffer; out: Float32Array; resolve: () => void; reject: () => void }[] = []

  /**
   * What three.js does for this looks for the answer at any time, also in the middle of a frame that is being
   * drawn, and then all of that has to be done first. Here it is fetched before a frame starts (see `poll`).
   */
  private readLater(target: THREE.WebGLRenderTarget, size: number, out: Float32Array) {
    const { renderer } = this.scene
    const gl = renderer.getContext() as WebGL2RenderingContext
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    const buffer = gl.createBuffer()!
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
    gl.bufferData(gl.PIXEL_PACK_BUFFER, out.byteLength, gl.STREAM_READ)
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, 0)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    renderer.setRenderTarget(before)
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    return new Promise<void>((resolve, reject) => {
      if (sync) this.pending.push({ sync, buffer, out, resolve, reject })
      else reject()
    })
  }

  /** Call at the start of every frame: hands out what the graphics card is done with. */
  poll() {
    const gl = this.scene.renderer.getContext() as WebGL2RenderingContext
    while (this.pending.length) {
      const { sync, buffer, out, resolve, reject } = this.pending[0]
      const isLost = gl.isContextLost()
      if (!isLost && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) return
      this.pending.shift()
      gl.deleteSync(sync)
      if (!isLost) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      }
      gl.deleteBuffer(buffer)
      if (isLost) reject()
      else resolve()
    }
  }

  /** While the graphics card is still busy with something to be read later, three.js leaves the buffer for that in place, and nothing else can be read. */
  private readNow(target: THREE.WebGLRenderTarget, size: number, out: Float32Array) {
    const { renderer } = this.scene
    const gl = renderer.getContext() as WebGL2RenderingContext
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    renderer.readRenderTargetPixels(target, 0, 0, size, size, out)
  }

  private placeAt(depth: number, ndc: THREE.Vector2, camera: THREE.PerspectiveCamera) {
    const isReversed = this.scene.camera.reversedDepth
    if (isReversed ? depth <= 0 : depth >= 1) return null
    return new THREE.Vector3(ndc.x, ndc.y, isReversed ? depth : depth * 2 - 1).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld)
  }

  dispose() {
    for (const { reject } of this.pending.splice(0)) reject()
    this.target.dispose()
    this.soonTarget.dispose()
    this.spot.depthTexture?.dispose()
    this.spot.dispose()
    this.material.dispose()
    this.block.dispose()
    this.blockMaterial.dispose()
    this.mesh.geometry.dispose()
  }
}
