/// <reference lib="webworker" />
import { easeSteps, type HeightPicture, readPicture, readRaw, writePng } from './height-files'
import { type HeightRange, heightsOf, levelsOf } from './height-map'

export type HeightTask =
  | { kind: 'read'; file: File }
  | { kind: 'fit'; picture: HeightPicture; res: number; range: HeightRange }
  | { kind: 'write'; data: Int16Array; res: number; isRaw: boolean }

declare const self: DedicatedWorkerGlobalScope

async function work(task: HeightTask): Promise<HeightPicture | Int16Array | Blob> {
  if (task.kind === 'fit') return heightsOf(task.picture, task.res, task.range)
  if (task.kind === 'write') {
    const levels = levelsOf(task.data, task.res, task.isRaw)
    return task.isRaw ? new Blob([levels]) : writePng(levels, task.res, task.res)
  }
  const isRaw = /\.(raw|r16)$/i.test(task.file.name)
  const picture = isRaw ? readRaw(new Uint8Array(await task.file.arrayBuffer())) : await readPicture(task.file)
  return picture.isCoarse ? { ...picture, values: easeSteps(picture) } : picture
}

self.onmessage = async ({ data }: MessageEvent<HeightTask>) => {
  try {
    self.postMessage({ result: await work(data) })
  } catch (ex) {
    self.postMessage({ problem: ex instanceof Error ? ex.message : String(ex) })
  }
}
