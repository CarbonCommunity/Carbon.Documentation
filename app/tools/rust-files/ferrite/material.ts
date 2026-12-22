import { assetKey } from '../unity/asset-database'
import type { MaterialData, MaterialTexture } from '../unity/material'
import { Records } from './binary'
import { shaderNameOf } from './shader-names'
import { fitToShader } from './shader-properties'

const MAGIC = 0x4c544d46 // "FMTL"
const VERSION = 2
const COLOR = 2

/** A material the way the cook leaves it: variants merged with what they come from, textures looked up. */
export function decodeMaterial(bytes: Uint8Array): MaterialData {
  const r = new Records(bytes)
  if (r.u32(0) !== MAGIC || r.u16(4) !== VERSION) {
    throw new Error('This Ferrite client stores its materials in a way that can’t be read here')
  }
  const offsets = r.section(256).offset
  const data = r.section(272).offset
  const string = (at: number) => r.string(offsets, data, r.i32(at))

  const textures: Record<string, MaterialTexture> = {}
  const list = r.section(176)
  for (let i = 0; i < list.count; i++) {
    const at = list.offset + i * 72
    const id = r.i64(at + 48)
    if (id !== 0n) {
      textures[string(at)] = { key: assetKey({ name: r.guid(at + 32) }, id), scale: [r.f32(at + 56), r.f32(at + 60)], offset: [r.f32(at + 64), r.f32(at + 68)] }
    }
  }
  const floats: Record<string, number> = {}
  const colors: Record<string, [number, number, number, number]> = {}
  const constants = r.section(192)
  for (let i = 0; i < constants.count; i++) {
    const at = constants.offset + i * 24
    if (r.u8(at + 4) === COLOR) {
      colors[string(at)] = [r.f32(at + 8), r.f32(at + 12), r.f32(at + 16), r.f32(at + 20)]
    } else {
      floats[string(at)] = r.f32(at + 8)
    }
  }
  // The ones the shader doesn't know are at the end.
  const words = r.section(208)
  const keywords = Array.from({ length: words.count - r.i32(168) }, (_, i) => string(words.offset + i * 4))
  const tags = r.section(224)
  let renderType = ''
  for (let i = 0; i + 1 < tags.count; i += 2) {
    if (string(tags.offset + i * 4) === 'RenderType') {
      renderType = string(tags.offset + i * 4 + 4)
    }
  }
  return fitToShader({
    name: string(156),
    shader: shaderNameOf(string(164), r.guid(48), r.i64(64)),
    keywords,
    renderType,
    renderQueue: r.i32(104),
    textures,
    floats,
    colors,
  })
}
