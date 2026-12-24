import type * as THREE from 'three'

/**
 * Textures that are the same for everything drawn in a frame. three.js counts texture units per program, so with every
 * change of program each of these moves to another unit and is bound anew. Here they keep one of their own, in the
 * upper half that no single program gets to.
 */
const PINNED = ['directionalShadowMap', 'envMap', 'dfgLUT', 'envVolumes', 'tCloudShadow', 'tTerrainBiome', 'tTerrainHeightShared', 'tSplat0Shared', 'tSplat1Shared', 'tAlbedoArrayShared', 'tNormalArrayShared']
const FIRST_UNIT = 16

/** The parts of three.js that aren't in its types. */
interface Uniform {
  id: string
  /** Of an array. */
  size?: number
  type?: number
  setValue(gl: WebGL2RenderingContext, value: unknown, textures: Units): void
}
interface Units {
  allocateTextureUnit(): number
}
interface Program {
  isReady(): boolean
  getUniforms(): { seq: Uniform[] }
}

/** How many numbers one of each kind is: float, vec2 to vec4 and mat2 to mat4, as WebGL numbers them. */
const SIZES = new Map([[0x1406, 1], [0x8b50, 2], [0x8b51, 3], [0x8b52, 4], [0x8b5a, 4], [0x8b5b, 9], [0x8b5c, 16]])

/** Sends an array only when something in it changed. three.js does that for single values, but not for arrays. */
function sendChanges(uniform: Uniform, size: number) {
  const send = uniform.setValue
  const known = new Float32Array(uniform.size! * size).fill(NaN)
  const next = new Float32Array(known.length)
  uniform.setValue = (gl, value, textures) => {
    const list = value as ArrayLike<number | { toArray(to: Float32Array, at: number): void }>
    if (typeof list[0] === 'number') for (let i = 0; i < next.length; i++) next[i] = list[i] as number
    else for (let i = 0; i < uniform.size!; i++) (list[i] as { toArray(to: Float32Array, at: number): void }).toArray(next, i * size)
    let i = 0
    while (i < next.length && known[i] === next[i]) i++
    if (i === next.length) return
    known.set(next)
    send.call(uniform, gl, value, textures)
  }
}

function pin(uniform: Uniform, unit: number) {
  const send = uniform.setValue
  let from: Units | null = null
  let pinned: Units | null = null
  uniform.setValue = (gl, value, textures) => {
    if (textures !== from) {
      from = textures
      pinned = Object.create(textures, { allocateTextureUnit: { value: () => unit } }) as Units
    }
    send.call(uniform, gl, value, pinned!)
  }
}

/** Makes the programs of a renderer cheaper to switch between, which happens a hundred times a frame. */
export class ProgramTuning {
  private readonly tuned = new WeakSet<Program>()
  private readonly units: number

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext()
    this.units = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number
  }

  /** Call once a frame. New programs are looked at one at a time, as the graphics card has to answer what is in them. */
  update() {
    const programs = (this.renderer.info.programs ?? []) as unknown as Program[]
    for (const program of programs) {
      if (this.tuned.has(program) || !program.isReady()) continue
      this.tuned.add(program)
      this.tune(program)
      return
    }
  }

  private tune(program: Program) {
    for (const uniform of program.getUniforms().seq) {
      const unit = FIRST_UNIT + PINNED.indexOf(uniform.id)
      if (unit >= FIRST_UNIT) {
        // An array of one shadow map is one unit as well.
        if (unit < this.units && (uniform.size ?? 1) === 1) pin(uniform, unit)
      } else if (uniform.size !== undefined && SIZES.has(uniform.type ?? 0)) sendChanges(uniform, SIZES.get(uniform.type!)!)
    }
  }
}
