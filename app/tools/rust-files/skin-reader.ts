import type { AssetLibrary } from './library'
import { readPicture } from './skin-picture'
import { isPaintable, paint, type GameSkin, type Skin, type Skinnable, splitSkin, wear, withSkin } from './skin'
import type { MaterialData } from './unity/material'
import type { RenderItem, TemplateData } from './unity/scene-extract'
import type { TextureData } from './unity/texture'

/** The game's models with skins on them. What has no skin comes straight from the library. */
export class SkinReader {
  private readonly skins = new Map<string, Skin>()
  private table: Promise<Map<string, Skinnable>> | null = null

  constructor(private readonly library: AssetLibrary) {}

  add(skin: Skin) {
    this.skins.set(skin.id, skin)
  }

  /** Adds a skin that comes with the game. Null when it isn't in the files, or what it is for isn't. */
  async fromGame(id: string): Promise<GameSkin | null> {
    const skin = await this.library.skin(id)
    const prefab = skin && (await this.skinnables()).get(skin.itemType)?.prefab
    if (!prefab) {
      return null
    }
    this.add(skin)
    return { skin, prefab }
  }

  private skinnables() {
    if (!this.table) {
      const table = this.library.skinnables().then((list) => new Map(list.map((x) => [x.itemType, x])))
      this.table = table
      // Everything with a skin needs it, so a read that failed isn't the last one.
      table.catch(() => this.table === table && (this.table = null))
    }
    return this.table
  }

  /** Which kinds of skins a prefab can have. */
  async typesFor(path: string): Promise<string[]> {
    const template = await this.library.prefab(path)
    const materials = new Set([...(template?.items ?? []), ...(template?.shadows ?? [])].flatMap((x) => x.materials))
    return [...(await this.skinnables()).values()].filter((x) => x.materials.some((key) => key && materials.has(key))).map((x) => x.itemType)
  }

  /** A skin for something else changes nothing, like in the game. */
  async prefab(path: string, withSkinned?: boolean): Promise<TemplateData | null> {
    const { name, id } = splitSkin(path)
    const template = await this.library.prefab(name, withSkinned)
    const skin = id && this.skins.get(id)
    if (template && skin && skin.isPicture) {
      return this.painted(template, id)
    }
    const replaced = skin && (await this.skinnables()).get(skin.itemType)?.materials.slice(0, skin.groups.length)
    if (!template || !replaced) {
      return template
    }
    const dress = (item: RenderItem): RenderItem => ({ ...item, materials: item.materials.map((key) => (key && replaced.includes(key) ? withSkin(key, id) : key)) })
    return { ...template, items: template.items.map(dress), shadows: template.shadows.map(dress) }
  }

  private async painted(template: TemplateData, id: string): Promise<TemplateData> {
    const keys = [...new Set([...template.items, ...template.shadows].flatMap((x) => x.materials))].filter((x) => x !== null)
    const materials = await Promise.all(keys.map((x) => this.library.material(x)))
    const paintable = new Set(keys.filter((_, i) => materials[i] && isPaintable(materials[i])))
    const dress = (item: RenderItem): RenderItem => ({ ...item, materials: item.materials.map((key) => (key && paintable.has(key) ? withSkin(key, id) : key)) })
    return { ...template, items: template.items.map(dress), shadows: template.shadows.map(dress) }
  }

  async material(key: string): Promise<MaterialData | null> {
    const { name, id } = splitSkin(key)
    const material = await this.library.material(name)
    const skin = id && this.skins.get(id)
    if (material && skin && skin.isPicture) {
      return paint(material, id)
    }
    const group = skin && skin.groups[(await this.skinnables()).get(skin.itemType)?.materials.indexOf(name) ?? -1]
    return material && group ? wear(material, group, id) : material
  }

  async texture(key: string, maxSize: number): Promise<TextureData | null> {
    const { name, id } = splitSkin(key)
    if (!id) {
      return this.library.texture(key, maxSize)
    }
    const [map, file] = name.split('/')
    const skin = this.skins.get(id)
    const inGame = skin?.keys?.get(file)
    if (inGame) {
      return this.library.texture(inGame, maxSize)
    }
    const picture = skin?.files.get(file)
    return picture ? readPicture(picture, map, maxSize) : null
  }
}
