import { blockRect, putCells } from '../model/cells'
import { emptyGrid, type Grid, GRID_NAMES, type GridName } from '../model/grids'
import type { Cover } from './cover'
import type { MapLists } from './map-copy'
import type { PackCrew } from './pack-crew'
import { FILE_VERSION, type FileMap, type WorldFile } from './world-file'

/**
 * Maps kept in the browser, so nothing is lost when the page closes, with a few earlier versions of each. The grids
 * are kept in blocks, and a version only has those of its own that changed since the one before: a hundred
 * megabytes each time would be too much.
 */
const NAME = 'carbon-maps'
const VERSIONS = 'versions'
const LISTS = 'lists'
const BLOCKS = 'blocks'

/** Of one map, without the newest. */
const MOST_VERSIONS = 9
const MOST_MAPS = 3
/** While someone works, how it was is put aside this often (ms). */
const EVERY = 5 * 60_000

/** Why there is a version: the file was opened, it was saved, someone worked on it, or went back to an earlier one. */
export type Why = 'opened' | 'saved' | 'work' | 'back'

export interface KeptGrid {
  res: number
  channels: number
  blocks: Float64Array
}

export interface Version {
  id: number
  /** The map it is of. */
  map: string
  name: string
  time: number
  why: Why
  /** The map as it was last. The others are earlier. */
  isLast: boolean
  /** Whether it is something else than the file on disk, and whether anything was ever done to it. */
  isChanged: boolean
  isTouched: boolean
  size: number
  objects: number
  revision: number
  /** The file it is saved to. */
  handle?: unknown
  /** When that file was written the last time that the editor knows of. */
  fileTime?: number
  picture?: Blob
  grids: Record<GridName, KeptGrid>
}

/** Everything of a version that isn't a grid. */
export interface KeptLists {
  lists: MapLists
  rest: FileMap[]
  order: string[]
  cover: Cover | null
  isFromFile: boolean
}

export type Block = { bytes: Uint8Array; size: number; isPacked: boolean }

let opening: Promise<IDBDatabase> | null = null
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => {
      const { result } = request
      result.createObjectStore(VERSIONS, { keyPath: 'id', autoIncrement: true })
      result.createObjectStore(LISTS)
      result.createObjectStore(BLOCKS)
    }
    request.onsuccess = () => {
      const { result } = request
      // A later version of the editor in another tab may want to change it.
      result.onversionchange = () => {
        result.close()
        opening = null
      }
      resolve(result)
    }
    request.onerror = () => {
      opening = null
      reject(request.error)
    }
  })
  return opening
}

const answer = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

/** All or nothing: a map kept by half would be worse than none. */
async function change<T>(run: (stores: { versions: IDBObjectStore; lists: IDBObjectStore; blocks: IDBObjectStore }) => Promise<T>) {
  const transaction = (await open()).transaction([VERSIONS, LISTS, BLOCKS], 'readwrite')
  const isDone = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new DOMException('Stopped', 'AbortError'))
  })
  isDone.catch(() => {})
  let out: T
  try {
    out = await run({ versions: transaction.objectStore(VERSIONS), lists: transaction.objectStore(LISTS), blocks: transaction.objectStore(BLOCKS) })
  } catch (ex) {
    try {
      transaction.abort()
    } catch {
      // It ended by itself already.
    }
    await isDone.catch(() => {})
    // The reason is in the transaction when it is the storage that failed.
    throw transaction.error ?? ex
  }
  await isDone
  return out
}

/** The newest first. */
export async function keptVersions(): Promise<Version[]> {
  const list = await answer<Version[]>((await open()).transaction(VERSIONS).objectStore(VERSIONS).getAll())
  return list.sort((a, b) => b.time - a.time)
}

/** Null when it, or a block of it, isn't there anymore. */
export async function readVersion(id: number, crew: PackCrew, onProgress: (part: number) => void): Promise<{ version: Version; kept: KeptLists; world: WorldFile } | null> {
  const db = await open()
  const transaction = db.transaction([VERSIONS, LISTS])
  const [version, kept] = await Promise.all([answer<Version | undefined>(transaction.objectStore(VERSIONS).get(id)), answer<KeptLists | undefined>(transaction.objectStore(LISTS).get(id))])
  if (!version || !kept) return null
  const { size, grids } = version
  const maps: FileMap[] = []
  for (const name of GRID_NAMES) {
    const { res, channels, blocks } = grids[name]
    const store = db.transaction(BLOCKS).objectStore(BLOCKS)
    const read = await Promise.all(Array.from(blocks, (key) => answer<Block | undefined>(store.get(key))))
    const grid = emptyGrid(name, res, channels)
    let isWhole = true
    await Promise.all(read.map(async (block, i) => {
      if (!block) return (isWhole = false)
      const bytes = block.isPacked ? await crew.unpack(block.bytes, block.size) : block.bytes
      putCells(grid, blockRect(grid, i), new (grid.data.constructor as new (buffer: ArrayBuffer) => Grid['data'])(bytes.buffer as ArrayBuffer))
    }))
    if (!isWhole) return null
    maps.push({ name: name === 'height' ? 'terrain' : name, data: new Uint8Array(grid.data.buffer) })
    onProgress(maps.length / GRID_NAMES.length)
  }
  return { version, kept, world: { version: FILE_VERSION, time: version.time, size, maps, objects: kept.lists.objects, paths: kept.lists.paths } }
}

/** Puts the newest version of a map in. Gives its number. */
export async function putVersion(next: Omit<Version, 'id' | 'isLast'>, kept: KeptLists, blocks: Map<number, Block>): Promise<number> {
  for (let room = 0; ; room++) {
    try {
      return await change(async (stores) => {
        const all = await answer<Version[]>(stores.versions.getAll())
        const own = all.filter((x) => x.map === next.map).sort((a, b) => a.time - b.time)
        const last = own.find((x) => x.isLast)
        const earlier = own.filter((x) => x !== last)
        const gone: Version[] = []
        if (last) {
          // How it was opened or saved is worth going back to, and so is some of the work in between.
          const isSame = !blocks.size && next.revision === last.revision && next.why !== 'back'
          // Only opened once more: it is still what it was.
          if (isSame && next.why === 'work') next.why = last.why
          const isKept = next.why === 'back' || (!isSame && (((last.why === 'opened' || last.why === 'saved') && next.why === 'work') || (last.isChanged && next.time - (earlier.at(-1)?.time ?? 0) > EVERY)))
          if (isKept) {
            earlier.push({ ...last, isLast: false })
            await answer(stores.versions.put(earlier.at(-1)))
          } else gone.push(last)
        }
        while (earlier.length > MOST_VERSIONS) gone.push(...earlier.splice(leastWorth(earlier, next.time), 1))
        const others = all.filter((x) => x.map !== next.map)
        const maps = [...new Set(others.sort((a, b) => b.time - a.time).map((x) => x.map))]
        gone.push(...others.filter((x) => maps.indexOf(x.map) >= MOST_MAPS - 1))
        // When there was no room the last time: other maps' earlier versions first, then other maps, then this one's.
        const spare = [...others.filter((x) => !x.isLast), ...others.filter((x) => x.isLast), ...earlier].filter((x) => !gone.some((y) => y.id === x.id))
        gone.push(...spare.slice(0, room * 3))
        await drop(stores, gone, all, next.grids)
        for (const [key, block] of blocks) stores.blocks.put(block, key)
        const id = Number(await answer(stores.versions.add({ ...next, isLast: true })))
        await answer(stores.lists.put(kept, id))
        return id
      })
    } catch (ex) {
      if (!isFull(ex) || room * 3 > (MOST_VERSIONS + 1) * MOST_MAPS) throw ex
    }
  }
}

export const isFull = (ex: unknown) => ex instanceof DOMException && ex.name === 'QuotaExceededError'

type Stores = Parameters<Parameters<typeof change>[0]>[0]

/** Takes versions out, with the blocks nothing else has. */
async function drop(stores: Stores, gone: Version[], all: Version[], also?: Version['grids']) {
  if (!gone.length) return
  const used = new Set<number>()
  const note = (grids: Version['grids']) => GRID_NAMES.forEach((x) => grids[x].blocks.forEach((key) => used.add(key)))
  const ids = new Set(gone.map((x) => x.id))
  for (const x of all) if (!ids.has(x.id)) note(x.grids)
  if (also) note(also)
  for (const { id, grids } of gone) {
    stores.versions.delete(id)
    stores.lists.delete(id)
    for (const name of GRID_NAMES) for (const key of grids[name].blocks) if (!used.has(key)) stores.blocks.delete(key)
  }
}

/** The one between two others that are the closest to each other, for how long ago it was. The first one stays: it is how the map was opened. */
function leastWorth(list: Version[], now: number) {
  let least = 1
  let worth = Infinity
  for (let i = 1; i < list.length - 1; i++) {
    const gap = (list[i + 1].time - list[i - 1].time) / (now - list[i].time + 60_000)
    if (gap >= worth) continue
    worth = gap
    least = i
  }
  return least
}

export const dropMap = (map: string) => change(async (stores) => {
  const all = await answer<Version[]>(stores.versions.getAll())
  await drop(stores, all.filter((x) => x.map === map), all)
})
