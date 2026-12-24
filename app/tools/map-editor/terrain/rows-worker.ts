/// <reference lib="webworker" />
import { type RowsJob, workRows } from './rows'

declare const self: DedicatedWorkerGlobalScope

self.onmessage = ({ data }: MessageEvent<RowsJob>) => {
  const done = workRows(data)
  self.postMessage(done, 'base' in done ? [done.base.buffer as ArrayBuffer, done.rough.buffer as ArrayBuffer] : [done.buffer as ArrayBuffer])
}
