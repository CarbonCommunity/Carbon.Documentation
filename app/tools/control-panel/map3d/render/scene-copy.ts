import * as THREE from 'three'

interface TargetProperties {
  __webglFramebuffer?: WebGLFramebuffer
  __webglMultisampledFramebuffer?: WebGLFramebuffer
}

/**
 * The picture and its depth as they are halfway through a frame, before water is drawn: water bends and
 * mirrors what is already there, and a target can't be read while it is drawn to.
 */
export class SceneCopy {
  readonly target: THREE.WebGLRenderTarget
  private frame = -1

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType)
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, depthTexture })
    this.target.texture.generateMipmaps = false
  }

  /** Before the frame is drawn: same size as what will be copied. */
  resize(width: number, height: number) {
    if (this.target.width !== width || this.target.height !== height) {
      this.target.setSize(width, height)
    }
    this.renderer.initRenderTarget(this.target)
  }

  /** While drawing: takes the copy, once a frame. */
  take(frame: number) {
    const { renderer } = this
    const source = renderer.getRenderTarget()
    if (this.frame === frame || !source || source.width !== this.target.width || source.height !== this.target.height) {
      return
    }
    const from = renderer.properties.get(source) as TargetProperties
    const to = renderer.properties.get(this.target) as TargetProperties
    const read = from.__webglMultisampledFramebuffer ?? from.__webglFramebuffer
    if (!read || !to.__webglFramebuffer) {
      return
    }
    this.frame = frame
    const gl = renderer.getContext() as WebGL2RenderingContext
    const { state } = renderer
    // three.js cuts drawing off at a rectangle for some targets, and copies obey it too.
    const isCut = gl.isEnabled(gl.SCISSOR_TEST)
    if (isCut) {
      gl.disable(gl.SCISSOR_TEST)
    }
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, read)
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.__webglFramebuffer)
    gl.blitFramebuffer(0, 0, source.width, source.height, 0, 0, source.width, source.height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null as unknown as WebGLFramebuffer)
    state.bindFramebuffer(gl.FRAMEBUFFER, read)
    if (isCut) {
      gl.enable(gl.SCISSOR_TEST)
    }
  }

  dispose() {
    this.target.depthTexture?.dispose()
    this.target.dispose()
  }
}
