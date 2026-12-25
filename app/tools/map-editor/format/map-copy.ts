import { blockCount, blockRect, copyCells, putCells } from '../model/cells'
import { GRID_NAMES, type Grid, type GridName, type Grids, gridsOf, mapsOf } from '../model/grids'
import { LOGIC_MAP, logicFile, type Placed, unpackLogic } from '../model/logic'
import { isRustEdit } from '../model/rustedit-data'
import { pictureOf } from '../terrain/land-picture'
import { type Cover, coverOf, covered } from './cover'
import { type Block, type KeptGrid, type KeptLists, putVersion, type Version } from './kept-maps'
import type { PackCrew } from './pack-crew'
import { FILE_VERSION, type FileMap, type FileObjects, type FilePath, type WorldFile } from './world-file'

/** Everything of a map that isn't a grid, flat so it can be handed over. */
export interface MapLists {
  objects: FileObjects
  /** What the editor knows of each object: its key, its group or 0, and whether someone chose its scale. */
  keys: Uint32Array
  groups: Uint32Array
  scaled: Uint8Array
  paths: FilePath[]
  /** The logic items, as JSON. */
  logic: string
  /** What RustEdit has in the map, for where everything is now. */
  old: FileMap[]
  isTouched: boolean
}

/** What a version is called and belongs to, which only the page knows. */
export type VersionNote = Pick<Version, 'map' | 'name' | 'why' | 'isChanged' | 'revision' | 'handle' | 'fileTime'>

const PICTURE = 144
/** Blocks get numbers no other tab gives. */
let lastBlock = Math.floor(Math.random() * 2 ** 31) * 2 ** 20

/** A copy of the open map beside the page. It writes the file and keeps the map in the browser, so the page never has to wait for either. */
export class MapCopy {
  private readonly size: number
  private readonly grids: Grids
  private readonly cover: Cover | null
  /** What this editor doesn't know, and the order things had in the file. */
  private readonly rest: FileMap[]
  private readonly order: string[]
  /** What changed since it was kept the last time. */
  private readonly changed = Object.fromEntries(GRID_NAMES.map((x) => [x, new Set<number>()])) as Record<GridName, Set<number>>
  private readonly kept: Partial<Record<GridName, KeptGrid>> = {}
  private picture: Blob | undefined

  /** Takes the map over: nobody else may change its grids. */
  constructor(
    world: WorldFile,
    private lists: MapLists,
    private readonly isFromFile: boolean,
    from?: { version: Version; kept: KeptLists }
  ) {
    const { grids, rest } = gridsOf(world.maps, world.size)
    this.size = world.size
    this.grids = grids
    this.cover = from ? from.kept.cover : coverOf(world.maps)
    this.rest = from ? from.kept.rest : rest.filter((x) => x.name !== LOGIC_MAP && !isRustEdit(x))
    this.order = from ? from.kept.order : isFromFile ? world.maps.map((x) => x.name) : []
    for (const name of GRID_NAMES) {
      if (from) this.kept[name] = from.version.grids[name]
      else for (let i = blockCount(grids[name]); i--; ) this.changed[name].add(i)
    }
  }

  putBlock(name: GridName, index: number, data: Grid['data']) {
    putCells(this.grids[name], blockRect(this.grids[name], index), data)
    this.changed[name].add(index)
  }

  setLists(lists: MapLists) {
    this.lists = lists
  }

  /** For the page, with grids of its own. */
  forPage(logic = this.extra()): WorldFile {
    const maps = GRID_NAMES.map((name) => ({ name: name === 'height' ? 'terrain' : name, data: bytesOf(this.grids[name].data).slice() }))
    // Copies, as the page gets the bytes themselves.
    const old = this.lists.old.map(({ name, data }) => ({ name, data: data.slice() }))
    return { ...this.head(), maps: logic ? [...maps, ...old, logic] : [...maps, ...old], unknown: this.rest.map((x) => x.name) }
  }

  get land() {
    return { grids: this.grids, size: this.size }
  }

  private head() {
    const { objects, paths } = this.lists
    return { version: FILE_VERSION, time: Date.now(), size: this.size, objects, paths }
  }

  /** The way it goes into a file. */
  toFile(): WorldFile {
    const extra = this.extra()
    const rest = [...this.rest, ...this.lists.old]
    const maps = mapsOf(this.grids, extra ? [...rest, extra] : rest)
    if (this.cover) maps.find((x) => x.name === 'height')!.data = covered(this.grids.height.data as Int16Array, this.cover)
    const place = new Map(this.order.map((x, i) => [x, i]))
    const at = (x: FileMap) => place.get(x.name) ?? Infinity
    // Sorting keeps those with the same name, or a new one, in the order they are in.
    if (place.size) maps.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
    return { ...this.head(), maps }
  }

  private extra(): FileMap | null {
    const { objects, keys, groups, scaled, logic, isTouched } = this.lists
    // A map that was only opened and saved doesn't get rules of the editor's own.
    if (this.isFromFile && !isTouched && !this.order.includes(LOGIC_MAP)) return null
    const { places, ids } = objects
    const placed: Placed[] = Array.from(keys, (key, i) => ({
      key,
      prefab: ids[i],
      position: [places[i * 9], places[i * 9 + 1], places[i * 9 + 2]],
      scale: [places[i * 9 + 6], places[i * 9 + 7], places[i * 9 + 8]],
      isScaled: scaled[i] === 1,
      group: groups[i] || undefined,
    }))
    const items = unpackLogic(logic)
    return { name: LOGIC_MAP, data: new TextEncoder().encode(JSON.stringify(logicFile(items, placed))) }
  }

  /** Keeps it in the browser. Only what changed since the last time is written. */
  async keep(note: VersionNote, crew: PackCrew) {
    const blocks = new Map<number, Block>()
    const grids = {} as Record<GridName, KeptGrid>
    const isNewLand = GRID_NAMES.some((x) => this.changed[x].size > 0)
    const packing: Promise<unknown>[] = []
    for (const name of GRID_NAMES) {
      const grid = this.grids[name]
      const { res, channels } = grid
      const keys = this.kept[name]?.blocks.slice() ?? new Float64Array(blockCount(grid))
      for (const index of this.changed[name]) {
        const key = ++lastBlock
        keys[index] = key
        const bytes = bytesOf(copyCells(grid, blockRect(grid, index)))
        const size = bytes.length
        const part = crew.pack(bytes).then((x) => blocks.set(key, { ...x, size }))
        part.catch(() => {})
        packing.push(part)
        if (packing.length > crew.depth) await packing.shift()
      }
      grids[name] = { res, channels, blocks: keys }
    }
    await Promise.all(packing)
    if (isNewLand || !this.picture) this.picture = await this.draw().catch(() => undefined)
    const { rest, order, cover, isFromFile, lists } = this
    const version = { ...note, isTouched: lists.isTouched, time: Date.now(), size: this.size, objects: lists.objects.count, picture: this.picture, grids }
    const id = await putVersion(version, { lists, rest, order, cover, isFromFile }, blocks)
    Object.assign(this.kept, grids)
    for (const name of GRID_NAMES) this.changed[name].clear()
    return id
  }

  /** From above, with nothing where the sea is. */
  private async draw() {
    const { res, heights, colors } = pictureOf(this.grids, this.size, PICTURE)
    const image = new ImageData(PICTURE, PICTURE)
    for (let z = 0; z < PICTURE; z++) {
      for (let x = 0; x < PICTURE; x++) {
        const from = (z * PICTURE + x) * 4
        const to = ((PICTURE - 1 - z) * PICTURE + x) * 4
        for (let c = 0; c < 3; c++) image.data[to + c] = colors[from + c]
        image.data[to + 3] = heights[z * res + x] * 130 + 60
      }
    }
    const canvas = new OffscreenCanvas(PICTURE, PICTURE)
    canvas.getContext('2d')!.putImageData(image, 0, 0)
    return canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
  }
}

export const bytesOf = ({ buffer, byteOffset, byteLength }: ArrayBufferView) => new Uint8Array(buffer as ArrayBuffer, byteOffset, byteLength)

/** The lists of a map right out of a file, the way MapDocument counts its keys. */
export function listsOf({ objects, paths, maps }: WorldFile): MapLists {
  const { count } = objects
  return { objects, keys: Uint32Array.from({ length: count }, (_, i) => i + 1), groups: new Uint32Array(count), scaled: new Uint8Array(count), paths, logic: '[]', old: maps.filter(isRustEdit), isTouched: false }
}
