/// <reference lib="webworker" />
import { type LandformId, makeLandform } from './landforms'

declare const self: DedicatedWorkerGlobalScope

self.onmessage = ({ data }: MessageEvent<{ id: LandformId; seed: number; res: number }>) => {
  const stamp = makeLandform(data.id, data.seed, data.res)
  self.postMessage(stamp, [stamp.heights.buffer as ArrayBuffer])
}
