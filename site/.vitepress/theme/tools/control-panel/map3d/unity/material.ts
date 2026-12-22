import { type AssetDatabase, type AssetKey, assetKey } from './asset-database'
import type { SerializedFile } from './serialized-file'

export interface MaterialTexture {
  key: AssetKey
  scale: [number, number]
  offset: [number, number]
}

/** The parts of a Unity material the viewer maps onto its own shaders. */
export interface MaterialData {
  name: string
  shader: string
  keywords: string[]
  renderType: string
  renderQueue: number
  textures: Record<string, MaterialTexture>
  floats: Record<string, number>
  colors: Record<string, [number, number, number, number]>
}

function pairs<T>(list: any): [string, T][] {
  if (!list) {
    return []
  }
  return list.map((p: any) => [p.first, p.second])
}

export async function decodeMaterial(material: any, file: SerializedFile, db: AssetDatabase, shaderName: (file: SerializedFile, pptr: any) => Promise<string>): Promise<MaterialData> {
  const saved = material.m_SavedProperties ?? {}
  const textures: Record<string, MaterialTexture> = {}
  for (const [name, env] of pairs<any>(saved.m_TexEnvs)) {
    const resolved = await db.resolve(file, env.m_Texture)
    if (resolved) {
      textures[name] = {
        key: assetKey(resolved.file, resolved.info.pathID),
        scale: [env.m_Scale.x, env.m_Scale.y],
        offset: [env.m_Offset.x, env.m_Offset.y],
      }
    }
  }
  const floats: Record<string, number> = {}
  for (const [name, value] of pairs<number>(saved.m_Floats)) {
    floats[name] = value
  }
  for (const [name, value] of pairs<number>(saved.m_Ints)) {
    floats[name] = value
  }
  const colors: Record<string, [number, number, number, number]> = {}
  for (const [name, c] of pairs<any>(saved.m_Colors)) {
    colors[name] = [c.r, c.g, c.b, c.a]
  }
  const tags = pairs<string>(material.stringTagMap)
  const renderType = tags.find(([k]) => k === 'RenderType')?.[1] ?? ''
  const keywords: string[] = material.m_ValidKeywords ?? (typeof material.m_ShaderKeywords === 'string' ? material.m_ShaderKeywords.split(' ').filter(Boolean) : [])

  return {
    name: material.m_Name ?? '',
    shader: await shaderName(file, material.m_Shader),
    keywords,
    renderType,
    renderQueue: material.m_CustomRenderQueue ?? -1,
    textures,
    floats,
    colors,
  }
}
