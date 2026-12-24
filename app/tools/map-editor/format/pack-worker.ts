/// <reference lib="webworker" />
import { packBlock, unpackBlock } from './lz4'

declare const self: DedicatedWorkerGlobalScope

/** One block of a map file. With a size it is unpacked to that many bytes, without one it is packed. */
export interface PackJob {
  bytes: Uint8Array
  size?: number
}
/** Not packed when that wouldn't have made it smaller. */
export type PackDone = { bytes: Uint8Array; isPacked: boolean } | { problem: string }

self.onmessage = ({ data: { bytes, size } }: MessageEvent<PackJob>) => {
  let done: PackDone
  try {
    if (size === undefined) {
      const packed = packBlock(bytes)
      done = { bytes: packed?.slice() ?? bytes, isPacked: !!packed }
    } else {
      const out = new Uint8Array(size)
      unpackBlock(bytes, out, 0)
      done = { bytes: out, isPacked: false }
    }
    self.postMessage(done, [done.bytes.buffer as ArrayBuffer])
  } catch (ex) {
    self.postMessage({ problem: ex instanceof Error ? ex.message : String(ex) } satisfies PackDone)
  }
}
