import type { MaterialData } from '../unity/material'

/**
 * Unity's build keeps exactly what a material's shader asks for: it fills in what was never set, and drops
 * what an earlier shader left behind. Ferrite keeps materials the way they were saved, so that is done here.
 */

/** Textures that shaders don't use, though materials of theirs still have them. */
const UNUSED: Record<string, string[]> = {
  'Core/Foliage': ['_MainTex', '_BumpMap', '_MetallicGlossMap', '_OcclusionMap', '_SpecGlossMap', '_DetailNormalMap', '_BiomeLayer_TintMask'],
  'Core/Fur': ['_MainTex', '_MetallicGlossMap', '_BumpMap'],
  'Core/Generic (deprecated)': ['_MainTex', '_BumpMap', '_MetallicGlossMap', '_OcclusionMap'],
  'Core/Liquid': ['_Normal'],
  'Core/Skin': ['_BumpMap', '_MainTex'],
  'Custom/FoliageDisplaceRefresh': ['_MainTex'],
  'Custom/Lightbulb': ['_EmissionMap', '_OcclusionMap'],
  'Custom/LiquidBottle': ['_Albedo'],
  'Custom/Standard Refraction': ['_MetallicGlossMap', '_OcclusionMap', '_NormalMap', '_DetailAlbedoMap', '_DetailMask', '_DetailNormalMap'],
  'Custom/Transparent With Detail': ['_Normal', '_SpecGlossMap'],
  'Developer/LocalCoord Diffuse (Metallic Setup)': ['_SpecGlossMap'],
  'Developer/LocalCoord Diffuse (Specular Setup)': ['_DetailAlbedoMap', '_DetailBlendMaskMap', '_DetailMetallicGlossMap', '_DetailNormalMap', '_MetallicGlossMap'],
  'Glass/GlassTransparent': ['_BumpMap'],
  'Nature/Cliff_Basic': ['_Normal'],
  'Nature/Cliff_Basic_Snow': ['_Normal'],
  'Nature/Cliff_LOD': ['_BaseColorMap', '_MainTex', '_NormalMap'],
  'Nature/Floating Ice Sheets': ['_DetailBlendMaskMap', '_DetailMetallicGlossMap', '_DetailNormalMap', '_DetailOcclusionMap', '_DetailSpecGlossMap', '_OcclusionMap', '_SpecGlossMap'],
  'Nature/Foliage': ['_DetailNormalMap', '_SpecGlossMap'],
  'Rust/AnimalTrail': ['_SpecGlossMap'],
  'Rust/Deferred Normals': ['_MetallicGlossMap', '_OcclusionMap', '_EmissionMap', '_BaseColorMap', '_NormalMap', '_TintMask', '_TranslucencyMap'],
  'Rust/Standard': ['_DetailBlendMaskMap', '_NormalMap', '_BaseColorMap', '_TranslucencyMap', '_BaseMap', '_Normal'],
  'Rust/Standard (Specular setup)': ['_MetallicGlossMap', '_NormalMap', '_BaseColorMap', '_Normal', '_DetailBlendMaskMap', '_DetailMetallicGlossMap', '_Albedo', '_SpecularMap', '_CliffDataMap', '_GlobalNormal', '_RockAlbedo', '_RockNormal', '_RockPackedSpec'],
  'Rust/Standard + Specular Glare': ['_BaseColorMap', '_NormalMap', '_TintMask', '_TranslucencyMap'],
  'Rust/Standard + Wind': ['_BaseColorMap'],
  'Rust/Standard + Wind (Specular setup)': ['_MetallicGlossMap'],
  'Rust/Standard Blend 4-Way': ['_OcclusionMap', '_DetailBlendMaskMap', '_DetailMetallicGlossMap', '_SpecGlossMap', '_DetailSpecGlossMap', '_NormalMap'],
  'Rust/Standard Blend 4-Way (Specular setup)': ['_MetallicGlossMap', '_OcclusionMap', '_DetailBlendMaskMap', '_DetailMetallicGlossMap', '_DetailSpecGlossMap'],
  'Rust/Standard Blend Layer': ['_DetailMask', '_SpecGlossMap', '_DetailSpecGlossMap', '_BaseColorMap', '_NormalMap', '_TranslucencyMap', '_DetailOcclusionMap'],
  'Rust/Standard Blend Layer (Specular setup)': ['_MetallicGlossMap', '_DetailMetallicGlossMap', '_DetailMask'],
  'Rust/Standard Cloth': ['_SpecGlossMap'],
  'Rust/Standard Cloth (Specular setup)': ['_MetallicGlossMap', '_Normal'],
  'Rust/Standard Decal': ['_SpecGlossMap', '_DetailBlendMaskMap', '_DetailMetallicGlossMap'],
  'Rust/Standard Decal (Poster)': ['_DetailAlbedoMap', '_DetailMask'],
  'Rust/Standard Decal (Specular setup)': ['_MetallicGlossMap'],
  'Rust/Standard Packed Mask Blend': ['_SpecGlossMap', '_OcclusionMap'],
  'Rust/Standard Particle': ['_BumpMap', '_MetallicGlossMap'],
  'Rust/Standard Terrain Blend (Specular setup)': ['_MetallicGlossMap', '_DetailBlendMaskMap', '_DetailSpecGlossMap', '_DetailMetallicGlossMap', '_BaseColorMap', '_EmissionMap', '_NormalMap', '_TranslucencyMap', '_DetailOcclusionMap'],
  'Shader Forge/BRZone': ['_MainTex'],
  'Unlit/TVStatic': ['_MainTex'],
}

/** What Rust's standard shaders start from. */
const DEFAULTS: Record<string, number> = {
  _AlbedoTintMask: 0,
  _MainTexUVSet: 0,
  _DetailBlendFactor: 8,
  _DetailBlendFalloff: 1,
  _DetailBlendMaskUVSet: 2,
  _ApplyVertexAlpha: 0,
  _ApplyVertexAlphaStrength: 1,
  _ApplyVertexColor: 0,
  _ApplyVertexColorStrength: 1,
  _BiomeLayer_TintSplatIndex: 0,
  _DetailBlendMaskMapInvert: 0,
  _DetailBlendMaskVertexSource: 0,
  _DetailBlendOverrideBaseOcclusion: 0,
  _OcclusionUVSet: 0,
  _DetailApplyBeforeBlendLayers: 0,
  _DetailBlendType: 0,
  _DetailOverlaySpecular: 0,
  _DoubleSided: 0,
  _TerrainLayer_BlendFactor: 1,
  _TerrainLayer_BlendFalloff: 10,
  _TerrainLayer_BlendMaskInvert: 0,
  _TerrainLayer_BlendMaskUVSet: 0,
  _TerrainLayer_BlendType: 0,
  _TerrainLayer_HeightFadeRange: 15,
  _TerrainLayer_HeightFadeStart: 2,
  _TerrainLayer_SteepnessFadeRange: 0.5,
  _TerrainLayer_SteepnessFadeStart: 0.5,
  _SecondaryDetail_BlendType: 0,
  _SecondaryDetail_NormalMapScale: 1,
  _SecondaryDetail_OverlaySmoothness: 0,
  _SecondaryDetail_OverlaySpecular: 0,
  _SecondaryDetail_UVSet: 0,
  _UVSec: 0,
  _DetailNormalMapScale: 1,
  _DetailOcclusionStrength: 1,
  _DetailOverlaySmoothness: 0,
  _ShoreWetnessLayer_BlendFactor: 2,
  _ShoreWetnessLayer_BlendFalloff: 2,
  _ShoreWetnessLayer_Range: 5,
  _ShoreWetnessLayer_WetAlbedoScale: 0.8,
  _ShoreWetnessLayer_WetSmoothness: 0.85,
}

const DEFAULT_COLORS: MaterialData['colors'] = {
  _SecondaryDetail_Color: [1, 1, 1, 1],
  _DetailColor: [1, 1, 1, 1],
}

export function fitToShader(material: MaterialData): MaterialData {
  for (const name of UNUSED[material.shader] ?? []) {
    delete material.textures[name]
  }
  if (material.shader.startsWith('Rust/Standard')) {
    material.floats = { ...DEFAULTS, _DetailApplyVertexAlphaToMask: material.shader === 'Rust/Standard' ? 1 : 0, ...material.floats }
    material.colors = { ...DEFAULT_COLORS, ...material.colors }
  }
  return material
}
