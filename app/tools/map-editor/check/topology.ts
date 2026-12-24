import type { MapDocument } from '../model/document'
import { type Grid, wholeOf } from '../model/grids'

/** What the worker needs: copies, as the map may change meanwhile. */
export interface TopologyJob {
  size: number
  height: Grid
  topology: Grid
  rules: { topology: boolean; tiers: boolean }
}

/** Works some topologies out from the shape of the land and adds them to what is there. Takes a second or two on a large map, but not here. */
export async function addTopology(document: MapDocument, name: string, rules: TopologyJob['rules'], bits: number) {
  const { height, topology } = document.grids
  const worker = new Worker(new URL('./topology-worker.ts', import.meta.url), { type: 'module' })
  const job: TopologyJob = { size: document.size, rules, height: { ...height, data: height.data.slice() }, topology: { ...topology, data: topology.data.slice() } }
  const found = await new Promise<Int32Array>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data)
    worker.onerror = () => reject(new Error('That couldn’t be worked out.'))
    worker.postMessage(job, [job.height.data.buffer, job.topology.data.buffer])
  }).finally(() => worker.terminate())
  document.edit(name, () => {
    const all = wholeOf(topology)
    document.touch('topology', all)
    const { data } = topology
    for (let i = 0; i < data.length; i++) data[i] |= found[i] & bits
    document.touched('topology', all)
  })
}
