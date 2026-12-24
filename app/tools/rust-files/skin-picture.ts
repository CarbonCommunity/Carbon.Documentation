import { PAINTED } from './skin'
import type { TextureData } from './unity/texture'

const NORMAL = /BumpMap|NormalMap/
/** What the game's own materials have as plain numbers, not as colours. */
const LINEAR = /BumpMap|NormalMap|OcclusionMap|Mask$/

let gl: WebGL2RenderingContext | null = null

/**
 * The pixels of a picture file, from the bottom row up. A 2D canvas would lose colours where they are see-through, and
 * that is where maps for shine keep how smooth something is.
 */
function pixelsOf(bitmap: ImageBitmap) {
  gl ??= new OffscreenCanvas(1, 1).getContext('webgl2')
  if (!gl) throw new Error('This browser can’t read the pictures of skins')
  const { width, height } = bitmap
  const texture = gl.createTexture()
  const frame = gl.createFramebuffer()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  const pixels = new Uint8Array(width * height * 4)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  gl.deleteFramebuffer(frame)
  gl.deleteTexture(texture)
  return pixels
}

/** Half the size, each pixel the middle of four. */
function halved(from: Uint8Array, width: number, height: number) {
  const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)]
  const out = new Uint8Array(w * h * 4)
  const right = width > 1 ? 4 : 0
  const up = height > 1 ? width * 4 : 0
  for (let y = 0, o = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * 2 * width + x * 2) * 4
      for (let c = i; c < i + 4; c++) out[o++] = (from[c] + from[c + right] + from[c + up] + from[c + right + up] + 2) >> 2
    }
  }
  return out
}

/** The same for a picture with see-through parts, whose colour, mostly black, would get into the edges next to them. */
function halvedSolid(from: Uint8Array, width: number, height: number) {
  const out = halved(from, width, height)
  const w = Math.max(1, width >> 1)
  const right = width > 1 ? 4 : 0
  const up = height > 1 ? width * 4 : 0
  for (let o = 0; o < out.length; o += 4) {
    const pixel = o / 4
    const i = (Math.floor(pixel / w) * 2 * width + (pixel % w) * 2) * 4
    const four = [i, i + right, i + up, i + right + up]
    const solid = four.reduce((sum, x) => sum + from[x + 3], 0)
    if (solid) for (let c = 0; c < 3; c++) out[o + c] = Math.round(four.reduce((sum, x) => sum + from[x + c] * from[x + 3], 0) / solid)
  }
  return out
}

/** A skin's picture, ready to be drawn with. `map` is what the material uses it as. */
export async function readPicture(file: Blob, map: string, maxSize: number): Promise<TextureData> {
  const options = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' } as const
  let bitmap = await createImageBitmap(file, options)
  const { width: fullWidth, height: fullHeight } = bitmap
  const part = maxSize / Math.max(fullWidth, fullHeight)
  if (part < 1) {
    bitmap.close()
    bitmap = await createImageBitmap(file, { ...options, resizeWidth: Math.max(1, Math.round(fullWidth * part)), resizeHeight: Math.max(1, Math.round(fullHeight * part)), resizeQuality: 'high' })
  }
  const { width, height } = bitmap
  const mips = [pixelsOf(bitmap)]
  bitmap.close()
  const isNormal = NORMAL.test(map)
  const isPainted = map === PAINTED
  // The game's own normal maps have a part of the direction in there.
  if (isNormal) for (let i = 3; i < mips[0].length; i += 4) mips[0][i] = 255
  for (let w = width, h = height; w > 1 || h > 1; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) mips.push((isPainted ? halvedSolid : halved)(mips.at(-1)!, w, h))
  return { name: map, format: 'RGBA8', srgb: !LINEAR.test(map), width, height, fullWidth, fullHeight, depth: 1, mips, wrapU: isPainted ? 1 : 0, wrapV: isPainted ? 1 : 0 }
}
