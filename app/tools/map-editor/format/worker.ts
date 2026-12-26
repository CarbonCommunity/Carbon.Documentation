/// <reference lib="webworker" />
import type { TerrainPictures } from '../../control-panel/map3d/render/terrain-field'
import type { SplatType } from '../../control-panel/map3d/world/map-data'
import type { PrefabStamp, WorldRules } from '../../rust-files/world-rules'
import type { MadeMonument } from '../generate/custom-monument'
import { buildWorld, type PlacedMonument, type WorldParts } from '../generate/world'
import type { Grid, GridName } from '../model/grids'
import { gridsOf, mapsOf } from '../model/grids'
import { LOGIC_MAP } from '../model/logic'
import type { Pin } from '../render/diorama/life'
import { createLandOnCores } from '../terrain/crew'
import { type LandPicture, pictureLand, pictureOf } from '../terrain/land-picture'
import type { LandOptions } from '../terrain/landscape'
import type { FileHandle } from './file-handle'
import { isFull, readVersion } from './kept-maps'
import { refuseLocked } from './locked'
import { listsOf, MapCopy, type MapLists, type VersionNote } from './map-copy'
import { closeNames, openNames } from './old-names'
import { PackCrew } from './pack-crew'
import { writeTo } from './save-file'
import { FILE_VERSION, readWorld, type WorldFile } from './world-file'

declare const self: DedicatedWorkerGlobalScope

/** What new land gets on it. The rules are the ones to go by, with everything somebody changed. */
export interface FillWorld {
  parts: WorldParts
  rules: WorldRules
  customs: MadeMonument[]
}

export type FileRequest =
  // These give a map, and the worker keeps a copy of it.
  | { type: 'read'; file: Blob }
  | { type: 'create'; options: LandOptions; world?: FillWorld }
  | { type: 'reopen'; version: number }
  | { type: 'take'; world: WorldFile }
  | { type: 'stamp'; stamp: PrefabStamp | null }
  // What happened to the map since.
  | { type: 'block'; grid: GridName; index: number; data: Grid['data'] }
  | { type: 'lists'; lists: MapLists }
  // What is done with the copy.
  | { type: 'pictures'; splats: SplatType[] | null }
  | { type: 'macro'; splats: SplatType[] }
  | { type: 'keep'; note: VersionNote }
  | { type: 'save'; to: FileHandle | null }
  | { type: 'picture'; options: LandOptions; cells: number }

/** How far a new map is, and what there is of it to look at. */
export interface MakingProgress {
  part: number
  text?: string
  /** Metres along each side, for a map that is only being opened. */
  size?: number
  picture?: LandPicture
  pins?: Pin[]
  lines?: Float32Array[]
}

export type FileReply =
  | ({ type: 'progress' } & MakingProgress)
  | { type: 'stamp'; path: string }
  | { type: 'world'; world: WorldFile; placed?: PlacedMonument[] }
  | { type: 'taken' }
  | { type: 'pictures'; pictures: TerrainPictures }
  | { type: 'macro'; macro: Uint8Array }
  | { type: 'kept'; version: number }
  | { type: 'saved'; size: number; file?: Blob; time?: number }
  | { type: 'picture'; picture: LandPicture }
  | { type: 'error'; message: string; isFull?: boolean }

/** Cells along each side of the pictures of land that is being made or opened. */
const SEEN = 512

const reply = (message: FileReply, transfer: Transferable[] = []) => self.postMessage(message, transfer)
const buffersOf = (views: ArrayBufferView[]) => [...new Set(views.map((x) => x.buffer as ArrayBuffer))]
const sendWorld = (world: WorldFile, placed?: PlacedMonument[]) => reply({ type: 'world', world, placed }, buffersOf(world.maps.map((x) => x.data)))

/** The page has the game's files, so it is asked for what a monument does to the land. */
let giveStamp: (stamp: PrefabStamp | null) => void = () => {}
const askStamp = (path: string) => new Promise<PrefabStamp | null>((resolve) => {
  giveStamp = resolve
  reply({ type: 'stamp', path })
})

/** The map this worker is there for. */
let copy: MapCopy | null = null
let crew: PackCrew | null = null
let resting: ReturnType<typeof setTimeout> | undefined

/** The other cores, for one job after another. They go when there is nothing to do for a while. */
async function withCrew<T>(run: (crew: PackCrew) => Promise<T>) {
  clearTimeout(resting)
  crew ??= new PackCrew()
  try {
    return await run(crew)
  } catch (ex) {
    // Some may still be busy with what nobody waits for anymore.
    crew.stop()
    crew = null
    throw ex
  } finally {
    resting = setTimeout(() => {
      crew?.stop()
      crew = null
    }, 10_000)
  }
}

async function fieldOfCopy(splats: SplatType[] | null) {
  // Only maps need it, not the pictures on the start screen this worker makes too.
  const { fieldOf } = await import('../render/ground-layer')
  const field = fieldOf(copy!.land)
  field.buildMacroColor(splats)
  return field
}

async function answer(data: FileRequest) {
  switch (data.type) {
    case 'block': return copy!.putBlock(data.grid, data.index, data.data)
    case 'lists': return copy!.setLists(data.lists)
    case 'read': {
      const bytes = new Uint8Array(await data.file.arrayBuffer())
      reply({ type: 'progress', part: 0.1 })
      const world = await withCrew((crew) => readWorld(bytes, crew, (part) => reply({ type: 'progress', part: 0.1 + part * 0.4 })))
      await openNames(world.maps, world.objects.count)
      // Before the page gets to see any of it.
      refuseLocked(world.maps)
      const { size } = world
      reply({ type: 'progress', part: 0.6, size, picture: pictureOf(gridsOf(world.maps, size).grids, size, SEEN) })
      copy = new MapCopy(world, listsOf(world), true)
      return sendWorld(copy.forPage(world.maps.find((x) => x.name === LOGIC_MAP) ?? null))
    }
    case 'reopen': {
      const found = await withCrew((crew) => readVersion(data.version, crew, (part) => reply({ type: 'progress', part: part * 0.6 })))
      if (!found) throw new Error('This version can’t be read anymore.')
      // It may be from before these were refused.
      refuseLocked([...found.kept.rest, ...found.kept.lists.old])
      copy = new MapCopy(found.world, found.kept.lists, found.kept.isFromFile, found)
      reply({ type: 'progress', part: 0.65, size: found.version.size })
      return sendWorld(copy.forPage())
    }
    case 'take': {
      refuseLocked(data.world.maps)
      copy = new MapCopy(data.world, listsOf(data.world), false)
      return reply({ type: 'taken' })
    }
    case 'pictures': {
      const { pictures } = await fieldOfCopy(data.splats)
      return reply({ type: 'pictures', pictures }, buffersOf([pictures.heights, pictures.normals, pictures.water, ...pictures.splats, pictures.biome, pictures.macro]))
    }
    case 'macro': {
      const { macro } = (await fieldOfCopy(data.splats)).pictures
      return reply({ type: 'macro', macro }, buffersOf([macro]))
    }
    case 'keep': return reply({ type: 'kept', version: await withCrew((crew) => copy!.keep(data.note, crew)) })
    case 'save': {
      const world = copy!.toFile()
      world.maps = await closeNames(world.maps, world.objects.count)
      const total = world.maps.reduce((sum, x) => sum + x.data.length, 0) + world.objects.count * 70
      let done = 0
      return reply({ type: 'saved', ...(await withCrew((crew) => writeTo(data.to, world, crew, (size) => reply({ type: 'progress', part: Math.min(1, (done += size) / total) })))) })
    }
    case 'picture': {
      const picture = pictureLand(data.options, data.cells)
      return reply({ type: 'picture', picture }, buffersOf([picture.heights, picture.colors, picture.biomes]))
    }
    case 'create': {
      const { world, placed } = await create(data.options, data.world)
      copy = new MapCopy(world, listsOf(world), false)
      return sendWorld(copy.forPage(null), placed)
    }
  }
}

async function create(options: LandOptions, world?: FillWorld): Promise<{ world: WorldFile; placed?: PlacedMonument[] }> {
  const { size, seed } = options
  const share = world ? 0.12 : 1
  const grids = await createLandOnCores(options, (part) => reply({ type: 'progress', part: part * share }))
  const head = { version: FILE_VERSION, time: Date.now(), size }
  if (world) {
    const { objects, paths, placed } = await buildWorld(grids, size, seed, world.parts, world.rules, world.customs, askStamp, ({ part, isNewLand, ...rest }) => {
      reply({ type: 'progress', part: share + part * (1 - share), picture: isNewLand ? pictureOf(grids, size, SEEN) : undefined, ...rest })
    })
    return { world: { ...head, maps: mapsOf(grids, []), objects, paths }, placed }
  }
  return { world: { ...head, maps: mapsOf(grids, []), objects: { count: 0, ids: new Uint32Array(), places: new Float32Array(), category: new Uint16Array(), categories: [] }, paths: [] } }
}

/** One after the other: what is saved has everything that was sent before, and nothing that comes after. */
let last: Promise<void> = Promise.resolve()

self.onmessage = ({ data }: MessageEvent<FileRequest>) => {
  if (data.type === 'stamp') return giveStamp(data.stamp)
  last = last.then(() => answer(data)).catch((ex) => reply({ type: 'error', message: ex instanceof Error ? ex.message : String(ex), isFull: isFull(ex) }))
}
