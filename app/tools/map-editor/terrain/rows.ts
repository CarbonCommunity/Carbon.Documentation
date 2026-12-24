import { BIOME_COUNT, SPLATS } from '../model/grids'
import { biomeRows, type GroundSource, groundRows, heightRows, type LandOptions, shapeRows, type Shapes } from './landscape'
import { Noise } from './noise'

/** Some rows of a new map, for one core. */
export type RowsJob = { res: number; z0: number; z1: number; options: LandOptions } & ({ type: 'shapes' } | { type: 'heights'; shapes: Shapes } | { type: 'biomes' } | { type: 'ground'; source: GroundSource; seed: number })
export type RowsDone = Int16Array | Uint8Array | Shapes

export function workRows(job: RowsJob): RowsDone {
  const { res, z0, z1, options } = job
  const { size, seed } = options
  const cells = (z1 - z0) * res
  if (job.type === 'shapes') return shapeRows(options, res, new Noise(seed), z0, z1)
  if (job.type === 'heights') {
    const out = new Int16Array(cells)
    heightRows(job.shapes, size, res, new Noise(seed), out, z0, z1)
    return out
  }
  if (job.type === 'biomes') {
    const out = new Uint8Array(cells * BIOME_COUNT)
    biomeRows(size, res, new Noise(seed), out, z0, z1)
    return out
  }
  const out = new Uint8Array(cells * SPLATS)
  groundRows(job.source, size, res, new Noise(job.seed), out, z0, z1)
  return out
}
