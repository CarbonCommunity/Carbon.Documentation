import type { PixelFormat } from './unity/texture'

/** What an asset is to someone looking for one. A skin is the icon of a workshop skin. */
export type AssetKind = 'prefab' | 'model' | 'texture' | 'sprite' | 'material' | 'sound' | 'animation' | 'font' | 'skin' | 'other'

export interface Catalog {
  /** Lower-case paths, sorted. What is two things, like a sprite's texture, a model with clips or a font's picture, is in both lists. */
  paths: Record<AssetKind, string[]>
  /** Unity's files say which pictures are sprites. Ferrite makes one of any picture, so there it goes by the path. */
  hasSpriteMarks: boolean
}

export interface Picture {
  /** Rows from the bottom up, one level and one layer. */
  pixels: Uint8Array
  format: PixelFormat
  /** Of `pixels`, which can be a smaller level. */
  width: number
  height: number
  fullWidth: number
  fullHeight: number
  /** The edges of a sprite that keep their size when it is sliced, in pixels of the full picture: left, bottom, right, top. */
  border: [number, number, number, number] | null
}

export interface Sound {
  /** A whole .ogg or .wav file. */
  bytes: Uint8Array
  type: 'audio/ogg' | 'audio/wav'
  channels: number
  frequency: number
  /** Seconds. */
  length: number
}

/** Where a wire or a pipe goes into something. */
export interface Socket {
  name: string
  /** IOType: electric, fluid, kinetic, generic, industrial. */
  type: number
  position: [number, number, number]
}

export interface PrefabFacts {
  /** Only what can be wired has these. */
  inputs?: Socket[]
  outputs?: Socket[]
  /** The scripts on its root object. */
  scripts: string[]
  /** The script that makes it something a server can spawn. */
  entity: string | null
  /** The server tells players how large it is. Else they see it at full size. */
  sendsSize?: boolean
  isEffect: boolean
  /** Only what players can put pictures on: the size the game has them in, and how many there are. */
  pictures?: { width: number; height: number; count: number }
}

const PICTURE = /\.(png|tga|psd|jpe?g|tif|bmp|gif|exr)$/
const INTERFACE = /^assets\/(icons|content\/ui|content\/workshop|bundled\/prefabs\/ui|plugins\/rust\.ui)\/|icon[^/]*\.\w+$/

export const isSkinPath = (path: string) => path.startsWith('assets/skins/')
/** Whether a picture looks like it was made for an interface. */
export const isInterfacePath = (path: string) => PICTURE.test(path) && INTERFACE.test(path)

export function emptyCatalog(hasSpriteMarks: boolean): Catalog {
  return { paths: { prefab: [], model: [], texture: [], sprite: [], material: [], sound: [], animation: [], font: [], skin: [], other: [] }, hasSpriteMarks }
}

export function sortCatalog(catalog: Catalog) {
  for (const list of Object.values(catalog.paths)) {
    list.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  }
  return catalog
}
