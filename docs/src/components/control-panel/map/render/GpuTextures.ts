import * as THREE from 'three'
import { expandToRgba, type PixelFormat, type TextureData } from '../unity/Texture'

export interface GpuCaps {
  s3tc: boolean
  s3tcSrgb: boolean
  bptc: boolean
  rgtc: boolean
  anisotropy: number
  /** Fragment shader texture units. */
  maxTextures: number
}

export function detectCaps(renderer: THREE.WebGLRenderer): GpuCaps {
  const ext = renderer.extensions
  return {
    s3tc: ext.has('WEBGL_compressed_texture_s3tc'),
    s3tcSrgb: ext.has('WEBGL_compressed_texture_s3tc_srgb'),
    bptc: ext.has('EXT_texture_compression_bptc'),
    rgtc: ext.has('EXT_texture_compression_rgtc'),
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
    maxTextures: renderer.capabilities.maxTextures,
  }
}

const COMPRESSED: Partial<Record<PixelFormat, { format: THREE.CompressedPixelFormat; cap: keyof GpuCaps; srgbCap: keyof GpuCaps }>> = {
  DXT1: { format: THREE.RGB_S3TC_DXT1_Format, cap: 's3tc', srgbCap: 's3tcSrgb' },
  DXT5: { format: THREE.RGBA_S3TC_DXT5_Format, cap: 's3tc', srgbCap: 's3tcSrgb' },
  BC7: { format: THREE.RGBA_BPTC_Format, cap: 'bptc', srgbCap: 'bptc' },
  BC4: { format: THREE.RED_RGTC1_Format, cap: 'rgtc', srgbCap: 'rgtc' },
  BC5: { format: THREE.RED_GREEN_RGTC2_Format, cap: 'rgtc', srgbCap: 'rgtc' },
}

const WRAP = [THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, THREE.MirroredRepeatWrapping, THREE.ClampToEdgeWrapping]

export interface TextureOptions {
  /** Force linear sampling (normal / mask maps), whatever the asset says. */
  linear?: boolean
}

/**
 * Uploads decoded Unity texture data as a three.js texture. Block-compressed formats go to the GPU
 * as-is; returns null when the GPU can't sample the format (e.g. BC7 without the BPTC extension).
 * Unity stores rows bottom-up and samples with v=0 at the bottom, same as WebGL without flipY.
 */
export function createTexture(data: TextureData, caps: GpuCaps, options: TextureOptions = {}): THREE.Texture | null {
  const levels = data.mips.map((mip, i) => ({
    data: mip,
    width: Math.max(1, data.width >> i),
    height: Math.max(1, data.height >> i),
  }))
  const compressed = COMPRESSED[data.format]
  let srgb = data.srgb && !options.linear
  let texture: THREE.Texture

  if (compressed) {
    if (!caps[compressed.cap]) {
      return null
    }
    if (srgb && !caps[compressed.srgbCap]) {
      srgb = false
    }
    if (data.depth > 1) {
      texture = new THREE.CompressedArrayTexture(levels as any, data.width, data.height, data.depth, compressed.format)
    } else {
      texture = new THREE.CompressedTexture(levels as any, data.width, data.height, compressed.format)
    }
  } else {
    // The asset worker already expands these; this only catches data that came another way.
    expandToRgba(data)
    let format: THREE.PixelFormat = THREE.RGBAFormat
    if (data.format === 'R8') {
      format = THREE.RedFormat
    } else if (data.format === 'RG8') {
      format = THREE.RGFormat
    }
    const converted = data.mips.map((mip, i) => ({ data: mip, width: Math.max(1, data.width >> i), height: Math.max(1, data.height >> i) }))
    if (data.depth > 1) {
      const array = new THREE.DataArrayTexture(converted[0].data, data.width, data.height, data.depth)
      array.format = format
      array.mipmaps = converted as any
      texture = array
    } else {
      const plain = new THREE.DataTexture(converted[0].data, data.width, data.height, format)
      plain.mipmaps = converted as any
      texture = plain
    }
    texture.unpackAlignment = 1
  }

  texture.name = data.name
  texture.flipY = false
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.wrapS = WRAP[data.wrapU] ?? THREE.RepeatWrapping
  texture.wrapT = WRAP[data.wrapV] ?? THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = levels.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  texture.generateMipmaps = false
  texture.anisotropy = Math.min(8, caps.anisotropy)
  texture.needsUpdate = true
  return texture
}
