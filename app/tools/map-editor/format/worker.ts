/// <reference lib="webworker" />
import type { PrefabStamp, WorldRules } from '../../rust-files/world-rules'
import { buildWorld, type WorldParts } from '../generate/world'
import { gridsOf, mapsOf } from '../model/grids'
import { createLandOnCores } from '../terrain/crew'
import type { LandOptions } from '../terrain/landscape'
import { type LandPicture, pictureLand, pictureOf } from '../terrain/land-picture'
import type { Pin } from '../render/diorama/life'
import { closeNames, openNames } from './old-names'
import { FILE_VERSION, readWorld, type WorldFile, writeWorld } from './world-file'

declare const self: DedicatedWorkerGlobalScope

export type FileRequest = { type: 'read'; file: Blob } | { type: 'write'; world: WorldFile } | { type: 'create'; options: LandOptions; world?: { parts: WorldParts; rules: WorldRules } } | { type: 'stamp'; stamp: PrefabStamp | null } | { type: 'picture'; options: LandOptions; cells: number }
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

export type FileReply = ({ type: 'progress' } & MakingProgress) | { type: 'stamp'; path: string } | { type: 'world'; world: WorldFile } | { type: 'file'; file: Blob } | { type: 'picture'; picture: LandPicture } | { type: 'error'; message: string }

/** Cells along each side of the pictures of land that is being made or opened. */
const SEEN = 512

const reply = (message: FileReply, transfer: Transferable[] = []) => self.postMessage(message, transfer)

function send(world: WorldFile) {
  const buffers = new Set<ArrayBuffer>([world.objects.ids.buffer as ArrayBuffer, world.objects.places.buffer as ArrayBuffer, world.objects.category.buffer as ArrayBuffer])
  for (const { data } of world.maps) buffers.add(data.buffer as ArrayBuffer)
  reply({ type: 'world', world }, [...buffers])
}

/** The page has the game's files, so it is asked for what a monument does to the land. */
let giveStamp: (stamp: PrefabStamp | null) => void = () => {}
const askStamp = (path: string) => new Promise<PrefabStamp | null>((resolve) => {
  giveStamp = resolve
  reply({ type: 'stamp', path })
})

self.onmessage = async ({ data }: MessageEvent<FileRequest>) => {
  try {
    if (data.type === 'stamp') giveStamp(data.stamp)
    else if (data.type === 'read') {
      const world = readWorld(new Uint8Array(await data.file.arrayBuffer()))
      await openNames(world.maps, world.objects.count)
      const picture = pictureOf(gridsOf(world.maps, world.size).grids, world.size, SEEN)
      reply({ type: 'progress', part: 0.6, size: world.size, picture })
      send(world)
    }
    else if (data.type === 'write') {
      const { world } = data
      const maps = await closeNames(world.maps, world.objects.count)
      reply({ type: 'file', file: new Blob(writeWorld({ ...world, maps }) as BlobPart[], { type: 'application/octet-stream' }) })
    }
    else if (data.type === 'picture') {
      const picture = pictureLand(data.options, data.cells)
      reply({ type: 'picture', picture }, [picture.heights.buffer as ArrayBuffer, picture.colors.buffer as ArrayBuffer, picture.biomes.buffer as ArrayBuffer])
    } else {
      const { options, world } = data
      const { size, seed } = options
      const share = world ? 0.12 : 1
      const grids = await createLandOnCores(options, (part) => reply({ type: 'progress', part: part * share }))
      if (world) {
        const { objects, paths } = await buildWorld(grids, size, seed, world.parts, world.rules, askStamp, ({ part, isNewLand, ...rest }) => {
          reply({ type: 'progress', part: share + part * (1 - share), picture: isNewLand ? pictureOf(grids, size, SEEN) : undefined, ...rest })
        })
        return send({ version: FILE_VERSION, time: Date.now(), size, maps: mapsOf(grids, []), objects, paths })
      }
      const none = { count: 0, ids: new Uint32Array(), places: new Float32Array(), category: new Uint16Array(), categories: [] }
      send({ version: FILE_VERSION, time: Date.now(), size, maps: mapsOf(grids, []), objects: none, paths: [] })
    }
  } catch (ex) {
    reply({ type: 'error', message: ex instanceof Error ? ex.message : String(ex) })
  }
}
