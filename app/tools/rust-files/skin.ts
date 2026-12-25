import type { AssetKey } from './unity/asset-database'
import type { MaterialData } from './unity/material'

/** What a skin changes on one of an item's materials. */
export interface SkinGroup {
  /** By the name the material has for it: the file it is in, or null to take the texture away. */
  textures: Record<string, string | null>
  floats: Record<string, number>
  colors: Record<string, [number, number, number, number]>
}

/** A skin from Steam's workshop, the way Steam keeps it: pictures, and a list of what they are for. */
export interface Skin {
  id: string
  /** What the game's list of skinnable things calls the item, like "Wood Storage Box". */
  itemType: string
  groups: SkinGroup[]
  files: Map<string, Blob>
  /** Of a skin that comes with the game, where its pictures are instead. */
  keys?: Map<string, AssetKey>
  /** Not from Steam: somebody's own picture, for whatever players can paint on. */
  isPicture?: boolean
}

/** An item that can have skins, and the materials these replace, in the order of a skin's groups. */
export interface Skinnable {
  itemType: string
  materials: (AssetKey | null)[]
  /** The prefab the workshop shows its skins on. */
  prefab: string
}

/** A skin that comes with the game, and the prefab to see it on. */
export interface GameSkin {
  skin: Skin
  prefab: string
}

/** What a material has a picture on it as. The game puts it into one of its decals, which one depends on the shader. */
export const PAINTED = '_PaintedTexture'
const PICTURE_FILE = 'picture.png'
const MARK = '#skin='
const FILE = /^[\w.-]+\.(png|jpe?g)$/i

/** The name of a model, material or texture as a skin has it. Everything that reads the game's files takes it for a thing of its own. */
export const withSkin = (name: string, id: string) => name + MARK + id

export function splitSkin(name: string): { name: string; id: string | null } {
  const at = name.lastIndexOf(MARK)
  return at < 0 ? { name, id: null } : { name: name.slice(0, at), id: name.slice(at + MARK.length) }
}

/** Null when it isn't one of a skin. */
export function readSkinList(text: string): Pick<Skin, 'itemType' | 'groups'> | null {
  let list: any
  try {
    list = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
  if (typeof list?.ItemType !== 'string' || !Array.isArray(list.Groups)) return null
  const groups = list.Groups.map((group: any): SkinGroup => {
    const textures: SkinGroup['textures'] = {}
    // "none" is what the game writes for one the skin has no use for.
    for (const [name, file] of Object.entries(group?.Textures ?? {})) if (file === 'none' || FILE.test(String(file))) textures[name] = file === 'none' ? null : String(file)
    const floats: SkinGroup['floats'] = {}
    for (const [name, value] of Object.entries(group?.Floats ?? {})) if (typeof value === 'number') floats[name] = value
    const colors: SkinGroup['colors'] = {}
    for (const [name, c] of Object.entries<any>(group?.Colors ?? {})) if (c) colors[name] = [c.r ?? 0, c.g ?? 0, c.b ?? 0, 1]
    return { textures, floats, colors }
  })
  return { itemType: list.ItemType, groups }
}

/** Somebody's own picture, to be put on things the way a skin is. */
export const pictureSkin = (id: string, picture: Blob): Skin => ({ id, itemType: '', groups: [], files: new Map([[PICTURE_FILE, picture]]), isPicture: true })

/** The parts of signs and frames that players paint. Of the layers of a neon sign, the one that shows the first picture. */
export const isPaintable = ({ name, shader, keywords }: MaterialData) =>
  /StandardWith(Two)?Decal/.test(shader) || keywords.includes('_DECAL_LAYER1AND2_ON') || (shader.endsWith('/NeonSign') && !name.endsWith('.bottom'))

/** The game's material with a picture on it. */
export const paint = (material: MaterialData, id: string): MaterialData => ({
  ...material,
  textures: { ...material.textures, [PAINTED]: { scale: [1, 1], offset: [0, 0], key: withSkin(`${PAINTED}/${PICTURE_FILE}`, id) } },
})

export const filesOf = (groups: SkinGroup[]) => [...new Set(groups.flatMap((x) => Object.values(x.textures)).filter((x) => x !== null))]

/** The game's material with what the skin changes. */
export function wear(material: MaterialData, { textures, floats, colors }: SkinGroup, id: string): MaterialData {
  const out: MaterialData = { ...material, floats: { ...material.floats, ...floats }, colors: { ...material.colors, ...colors }, textures: { ...material.textures } }
  for (const [name, file] of Object.entries(textures)) {
    if (file === null) delete out.textures[name]
    // The names of maps say how they are read, and one picture may be used as two.
    else out.textures[name] = { scale: material.textures[name]?.scale ?? [1, 1], offset: material.textures[name]?.offset ?? [0, 0], key: withSkin(`${name}/${file}`, id) }
  }
  // The game cuts away what a skin's picture has as see-through, also where the plain material is solid.
  if (textures._MainTex && floats._Cutoff > 0 && !out.keywords.includes('_ALPHATEST_ON')) out.keywords = [...out.keywords, '_ALPHATEST_ON']
  const glow = colors._EmissionColor
  if (glow && glow[0] + glow[1] + glow[2] > 0 && !out.keywords.includes('_EMISSION')) out.keywords = [...out.keywords, '_EMISSION']
  return out
}
