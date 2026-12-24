/// <reference lib="webworker" />
import type { Grids } from '../model/grids'
import { applyTopology } from '../terrain/landscape'
import type { TopologyJob } from './topology'

declare const self: DedicatedWorkerGlobalScope

self.onmessage = ({ data: { size, height, topology, rules } }: MessageEvent<TopologyJob>) => {
  // Of the ground, only how many cells it has is asked for.
  applyTopology({ height, topology, splat: { ...topology, name: 'splat' } } as unknown as Grids, size, { ...rules, ground: false, seed: size })
  const cells = topology.data as Int32Array
  self.postMessage(cells, [cells.buffer as ArrayBuffer])
}
