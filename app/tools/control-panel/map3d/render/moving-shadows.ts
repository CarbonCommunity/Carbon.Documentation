import * as THREE from 'three'

/** Pixels around something that moves, for what rounding takes away. */
const MARGIN = 2
/** Within this part of the fine shadows only those are read (see shadow-tiles). */
const FINE_ENDS = 0.86

/** The shadows of the world where something that moves is about to be drawn, to put back once it's elsewhere. */
interface Patch {
  target: THREE.WebGLRenderTarget
  x: number
  y: number
  width: number
  height: number
  /** The texture has something else there now. */
  isUsed: boolean
}

interface Mover {
  object: THREE.Object3D
  center: THREE.Vector3
  radius: number
  patches: (Patch | null)[]
}

/**
 * Shadows of the few things that move, on top of those of a world that stands still. Drawing all of the world again for
 * someone who walks costs milliseconds, so instead the small rectangle they are in is kept, and put back when they left it.
 */
export class MovingShadows {
  private readonly movers = new Map<THREE.Object3D, Mover>()
  /** Of what is gone, and still has to be wiped from the shadows. */
  private left: Patch[] = []
  private readonly spare: Patch[] = []
  private readonly hidden: THREE.Object3D[] = []
  private hasNews = false
  private isDue = false
  private readonly at = new THREE.Vector3()

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** Something is there now. `center` is in the space of three.js, and nothing of the object may be farther from it than `radius`. */
  move(object: THREE.Object3D, center: THREE.Vector3, radius: number) {
    let mover = this.movers.get(object)
    if (!mover) this.movers.set(object, (mover = { object, center: new THREE.Vector3(), radius, patches: [null, null] }))
    mover.center.copy(center)
    mover.radius = radius
    this.hasNews = true
  }

  remove(object: THREE.Object3D) {
    const mover = this.movers.get(object)
    if (!mover) return
    this.movers.delete(object)
    this.left.push(...mover.patches.filter((x) => x !== null))
    this.hasNews = true
  }

  /** Before the picture is drawn. What else draws the scene in between doesn't know where things are yet. */
  prepare() {
    this.isDue = true
  }

  /** What moves doesn't belong in the shadows of the world. */
  hide() {
    for (const { object } of this.movers.values()) {
      if (!object.visible) continue
      object.visible = false
      this.hidden.push(object)
    }
  }

  /** All shadows of the world were drawn again. */
  show() {
    for (const object of this.hidden) object.visible = true
    this.hidden.length = 0
    for (const { patches } of this.movers.values()) for (const patch of patches) if (patch) patch.isUsed = false
    for (const patch of this.left) patch.isUsed = false
    this.hasNews = true
  }

  /** `draw` gives an object's shadow to one of the two sizes. */
  draw(shadow: THREE.DirectionalLightShadow, cameras: [fine: THREE.OrthographicCamera, wide: THREE.OrthographicCamera], draw: (object: THREE.Object3D, tile: number) => void) {
    const { mapSize } = shadow
    const map = shadow.map as THREE.WebGLRenderTarget | null
    // One that isn't twice as wide as high stands in for shadows that are off.
    if (!this.isDue || !this.hasNews || !map || map.width !== map.height * 2) return
    this.isDue = this.hasNews = false
    this.renderer.state.setScissorTest(false)
    // All of it is clean before any of it is kept: they can be close to each other.
    for (const { patches } of this.movers.values()) for (const patch of patches) if (patch) this.putBack(patch, map)
    for (const patch of this.left) {
      this.putBack(patch, map)
      this.spare.push(patch)
    }
    this.left.length = 0
    for (const mover of this.movers.values()) {
      for (let tile = 0; tile < 2; tile++) this.keep(mover, tile, cameras, mapSize.x, map)
    }
    map.scissorTest = true
    for (let tile = 0; tile < 2; tile++) {
      for (const { object, patches } of this.movers.values()) {
        const patch = patches[tile]
        if (!patch?.isUsed) continue
        map.scissor.set(patch.x, patch.y, patch.width, patch.height)
        const { visible } = object
        object.visible = true
        draw(object, tile)
        object.visible = visible
      }
    }
    map.scissorTest = false
    map.scissor.set(0, 0, map.width, map.height)
    this.renderer.setRenderTarget(this.renderer.getRenderTarget())
  }

  private putBack(patch: Patch, map: THREE.WebGLRenderTarget) {
    if (!patch.isUsed) return
    patch.isUsed = false
    this.copy(patch.target, map, 0, 0, patch.x, patch.y, patch.width, patch.height)
  }

  /** Keeps what is where it will be drawn, if that is a part of this size that anything reads. */
  private keep({ center, radius, patches }: Mover, tile: number, cameras: [fine: THREE.OrthographicCamera, wide: THREE.OrthographicCamera], size: number, map: THREE.WebGLRenderTarget) {
    const camera = cameras[tile]
    const { x, y } = this.at.copy(center).applyMatrix4(camera.matrixWorldInverse)
    // The wide ones only count where the fine ones end.
    if (tile === 1 && Math.max(Math.abs(x), Math.abs(y)) + radius < cameras[0].right * FINE_ENDS) return
    const perMetre = size / (camera.right * 2)
    const edge = (at: number) => Math.min(size, Math.max(0, at))
    const left = edge(Math.floor((x - radius + camera.right) * perMetre) - MARGIN)
    const right = edge(Math.ceil((x + radius + camera.right) * perMetre) + MARGIN)
    const bottom = edge(Math.floor((y - radius + camera.top) * perMetre) - MARGIN)
    const top = edge(Math.ceil((y + radius + camera.top) * perMetre) + MARGIN)
    const [width, height] = [right - left, top - bottom]
    if (width <= 0 || height <= 0) return
    let patch = patches[tile]
    if (!patch || patch.target.width < Math.max(width, height)) {
      if (patch) this.spare.push(patch)
      patch = patches[tile] = this.take(Math.max(width, height))
    }
    Object.assign(patch, { x: left + tile * size, y: bottom, width, height, isUsed: true })
    this.copy(map, patch.target, patch.x, patch.y, 0, 0, width, height)
  }

  private take(least: number): Patch {
    const found = this.spare.findIndex((x) => x.target.width >= least)
    if (found >= 0) return this.spare.splice(found, 1)[0]
    const size = THREE.MathUtils.ceilPowerOfTwo(least)
    // The same kind as the shadows have, or it can't be copied.
    const target = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType) })
    this.renderer.initRenderTarget(target)
    return { target, x: 0, y: 0, width: 0, height: 0, isUsed: false }
  }

  private copy(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, x: number, y: number, toX: number, toY: number, width: number, height: number) {
    const { properties, state } = this.renderer
    const [read, write] = [from, to].map((x) => (properties.get(x) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer)
    if (!read || !write) return
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, read)
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, write)
    gl.blitFramebuffer(x, y, x + width, y + height, toX, toY, toX + width, toY + height, gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null as unknown as WebGLFramebuffer)
  }

  dispose() {
    for (const { target } of [...this.spare, ...this.left, ...[...this.movers.values()].flatMap((x) => x.patches.filter((y) => y !== null))]) {
      target.depthTexture?.dispose()
      target.dispose()
    }
    this.movers.clear()
    this.spare.length = this.left.length = 0
  }
}
