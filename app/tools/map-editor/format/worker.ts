/// <reference lib="webworker" />
import { mapsOf } from '../model/grids'
import { createLand, type LandOptions } from '../terrain/landscape'
import { FILE_VERSION, readWorld, type WorldFile, writeWorld } from './world-file'

declare const self: DedicatedWorkerGlobalScope

export type FileRequest = { type: 'read'; file: Blob } | { type: 'write'; world: WorldFile } | { type: 'create'; options: LandOptions }
export type FileReply = { type: 'progress'; part: number } | { type: 'world'; world: WorldFile } | { type: 'file'; file: Blob } | { type: 'error'; message: string }

const reply = (message: FileReply, transfer: Transferable[] = []) => self.postMessage(message, transfer)

function send(world: WorldFile) {
  const buffers = new Set<ArrayBuffer>([world.objects.ids.buffer as ArrayBuffer, world.objects.places.buffer as ArrayBuffer, world.objects.category.buffer as ArrayBuffer])
  for (const { data } of world.maps) buffers.add(data.buffer as ArrayBuffer)
  reply({ type: 'world', world }, [...buffers])
}

self.onmessage = async ({ data }: MessageEvent<FileRequest>) => {
  try {
    if (data.type === 'read') send(readWorld(new Uint8Array(await data.file.arrayBuffer())))
    else if (data.type === 'write') reply({ type: 'file', file: new Blob(writeWorld(data.world) as BlobPart[], { type: 'application/octet-stream' }) })
    else {
      const grids = createLand(data.options, (part) => reply({ type: 'progress', part }))
      const none = { count: 0, ids: new Uint32Array(), places: new Float32Array(), category: new Uint16Array(), categories: [] }
      send({ version: FILE_VERSION, time: Date.now(), size: data.options.size, maps: mapsOf(grids, []), objects: none, paths: [] })
    }
  } catch (ex) {
    reply({ type: 'error', message: ex instanceof Error ? ex.message : String(ex) })
  }
}
