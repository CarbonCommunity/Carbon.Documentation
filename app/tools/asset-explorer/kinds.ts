import { Box, Boxes, Clapperboard, File, Image, LayoutDashboard, PaintBucket, Shirt, Sticker, Type, Volume2 } from '@lucide/vue'
import type { Component } from 'vue'
import type { AssetKind, Catalog } from '../rust-files/catalog'

/** A section of the explorer. `cui` are the pictures an interface can use, sorted for that. */
export type Section = AssetKind | 'cui'

export interface SectionInfo {
  id: Section
  name: string
  icon: Component
  /** One line on what is in it. */
  about: string
  /** What the search field asks for. */
  example: string
  isList?: boolean
}

export const SECTIONS: SectionInfo[] = [
  { id: 'cui', name: 'For interfaces', icon: LayoutDashboard, about: 'Sprites a CUI or LUI interface can show. Copy the path into your plugin.', example: 'arrow, lock, background' },
  { id: 'prefab', name: 'Prefabs', icon: Boxes, about: 'What the game places in the world: entities, effects, buildings and props.', example: 'autoturret or an ID' },
  { id: 'model', name: 'Models', icon: Box, about: 'The 3D models that prefabs are made of.', example: 'chair, w_ak47u' },
  { id: 'texture', name: 'Textures', icon: Image, about: 'Every picture, from surfaces and normal maps to flipbooks.', example: 'wood, rust_metal' },
  { id: 'sprite', name: 'Sprites', icon: Sticker, about: 'Pictures the game uses in its own interface and in the world.', example: 'icon, map' },
  { id: 'material', name: 'Materials', icon: PaintBucket, about: 'How surfaces look, each on a ball.', example: 'glass, concrete' },
  { id: 'sound', name: 'Sounds', icon: Volume2, about: 'Every recording in the game. Press play to hear one.', example: 'door, footstep metal', isList: true },
  { id: 'animation', name: 'Animations', icon: Clapperboard, about: 'How players, animals, weapons and doors move. Each plays on a model that fits.', example: 'reload, wave, run', isList: true },
  { id: 'font', name: 'Fonts', icon: Type, about: 'What the game writes with. Type something to see how each one looks.', example: 'roboto, icons' },
  { id: 'skin', name: 'Skins', icon: Shirt, about: 'Accepted workshop skins by their workshop number, as icons and in 3D.', example: '1058431260' },
  { id: 'other', name: 'Everything else', icon: File, about: 'Data, shaders and other files without anything to look at.', example: 'lootspawn, .shader', isList: true },
]

export const infoOf = (id: Section) => SECTIONS.find((x) => x.id === id)!

export interface Collection {
  id: string
  name: string
  has: (path: string) => boolean
}

const under = (...folders: string[]) => (path: string) => folders.some((x) => path.startsWith(x))
const isIcon = under('assets/icons/')
const isInterface = under('assets/content/ui/', 'assets/plugins/rust.ui/')
const isMenu = under('assets/bundled/prefabs/ui/', 'assets/content/workshop/')
const isItem = under('assets/prefabs/')
const isSkin = under('assets/skins/')

/** The sprites for interfaces, the ones made for one first. */
export const COLLECTIONS: Collection[] = [
  { id: 'icons', name: 'Icons', has: isIcon },
  { id: 'interface', name: 'Backgrounds and game UI', has: isInterface },
  { id: 'items', name: 'Items', has: isItem },
  { id: 'menus', name: 'Menus', has: isMenu },
  { id: 'skins', name: 'Skins', has: isSkin },
  { id: 'world', name: 'Everything else', has: (path) => !isIcon(path) && !isInterface(path) && !isMenu(path) && !isItem(path) && !isSkin(path) },
]

export function pathsOf(catalog: Catalog, section: Section): string[] {
  if (section !== 'cui') return catalog.paths[section]
  const { sprite, skin } = catalog.paths
  return COLLECTIONS.flatMap((x) => (x.id === 'skins' ? skin : sprite.filter(x.has)))
}

export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
/** Shorter, for next to the name. */
export const stemOf = (path: string) => nameOf(path).replace(/\.\w+$/, '')
/** A skin's file is always called icon.png, so its number says more. */
export const titleOf = (path: string) => (isSkin(path) ? path.split('/')[2] : stemOf(path))
