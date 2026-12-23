import type * as THREE from 'three'
import type { Rect } from '../model/grids'

/** The part of three.js that keeps what it knows of a texture isn't in its types. */
interface Internals {
  properties: { get(texture: THREE.Texture): { __webglTexture?: WebGLTexture; __version?: number } }
  state: { bindTexture(type: number, texture: WebGLTexture): void; pixelStorei(name: number, value: number): void }
}

/** Sends only some of a texture to the graphics card. A whole height map a frame would be far too much. */
export function uploadPart(renderer: THREE.WebGLRenderer, texture: THREE.DataTexture, { x0, z0, x1, z1 }: Rect, format: 'rgba8' | 'r8' | 'r32f') {
  const { properties, state } = renderer as unknown as Internals
  const { __webglTexture: known, __version: version } = properties.get(texture)
  if (!known || version !== texture.version) {
    texture.needsUpdate = true
    return
  }
  const gl = renderer.getContext() as WebGL2RenderingContext
  const { data, width } = texture.image as { data: ArrayBufferView; width: number }
  state.bindTexture(gl.TEXTURE_2D, known)
  state.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
  state.pixelStorei(gl.UNPACK_ROW_LENGTH, width)
  state.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0)
  state.pixelStorei(gl.UNPACK_SKIP_ROWS, z0)
  gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, z0, x1 - x0 + 1, z1 - z0 + 1, format === 'rgba8' ? gl.RGBA : gl.RED, format === 'r32f' ? gl.FLOAT : gl.UNSIGNED_BYTE, data)
  state.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
  state.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
  state.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
}
