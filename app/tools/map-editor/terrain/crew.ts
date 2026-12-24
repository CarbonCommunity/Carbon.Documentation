import { emptyGrids, type Grid, type Grids } from '../model/grids'
import { applyTopology, coarseOf, createLand, type LandOptions, type Shapes } from './landscape'
import type { RowsDone, RowsJob } from './rows'

/** More than this mostly wait for memory. */
const MOST = 8

/** Omit, for each kind of job by itself. */
type JobOf<T> = T extends unknown ? Omit<T, 'res' | 'z0' | 'z1' | 'options'> : never

/** A worker for each core, that do rows of the same map. */
class Crew {
  private readonly workers: Worker[]

  constructor(count: number, private readonly options: LandOptions) {
    this.workers = Array.from({ length: count }, () => new Worker(new URL('./rows-worker.ts', import.meta.url), { type: 'module', name: 'land-rows' }))
  }

  /** Splits rows into parts and has them done. Twice as many parts as workers: some rows take longer than others. */
  async each(rows: number, res: number, jobOf: (z0: number, z1: number) => JobOf<RowsJob>, take: (done: RowsDone, z0: number, z1: number) => void) {
    const count = this.workers.length * 2
    let next = 0
    await Promise.all(
      this.workers.map(async (worker) => {
        while (next < count) {
          const part = next++
          const z0 = Math.floor((rows * part) / count)
          const z1 = Math.floor((rows * (part + 1)) / count)
          const job = { ...jobOf(z0, z1), res, z0, z1, options: this.options } as RowsJob
          const done = await new Promise<RowsDone>((resolve, reject) => {
            worker.onmessage = ({ data }) => resolve(data)
            worker.onerror = (event) => reject(new Error(event.message))
            worker.postMessage(job)
          })
          take(done, z0, z1)
        }
      })
    )
  }

  stop() {
    for (const worker of this.workers) worker.terminate()
  }
}

/** Puts rows back into all layers of a grid. */
function putRows({ data, res, channels }: Grid, rows: Uint8Array, z0: number, z1: number) {
  const cells = (z1 - z0) * res
  for (let c = 0; c < channels; c++) data.set(rows.subarray(c * cells, (c + 1) * cells), (c * res + z0) * res)
}

/** The same land as createLand, to the last bit, by several cores at once. */
export async function createLandOnCores(options: LandOptions, onProgress: (part: number) => void): Promise<Grids> {
  // Half of them: the others are mostly the second threads of the same cores, and the page wants to go on too.
  const count = Math.min(MOST, (navigator.hardwareConcurrency || 1) >> 1)
  if (count < 2 || options.shape === 'ocean' || typeof Worker === 'undefined') return createLand(options, onProgress)
  let crew: Crew | null = null
  try {
    crew = new Crew(count, options)
    return await create(crew, options, onProgress)
  } catch (ex) {
    // A browser that doesn't let a worker have workers, or no memory for this many.
    console.warn('Making the land on one core:', ex)
    crew?.stop()
    return createLand(options, onProgress)
  } finally {
    crew?.stop()
  }
}

async function create(crew: Crew, options: LandOptions, onProgress: (part: number) => void) {
  const { size, biome } = options
  const grids = emptyGrids(size)
  const { res } = grids.height
  const { coarse } = coarseOf(res)
  const shapes: Shapes = { base: new Float32Array(coarse * coarse), rough: new Float32Array(coarse * coarse) }
  await crew.each(coarse, res, () => ({ type: 'shapes' }), (done, z0) => {
    const { base, rough } = done as Shapes
    shapes.base.set(base, z0 * coarse)
    shapes.rough.set(rough, z0 * coarse)
  })
  onProgress(0.2)
  await crew.each(res, res, () => ({ type: 'heights', shapes }), (done, z0) => grids.height.data.set(done as Int16Array, z0 * res))
  onProgress(0.4)

  const cells = grids.splat.res
  if (biome === 'bands') await crew.each(cells, cells, () => ({ type: 'biomes' }), (done, z0, z1) => putRows(grids.biome, done as Uint8Array, z0, z1))
  else (grids.biome.data as Uint8Array).fill(255, biome * cells * cells, (biome + 1) * cells * cells)
  onProgress(0.5)

  const { heights, slopes, toSea } = applyTopology(grids, size, { ground: true, topology: true, tiers: true, seed: options.seed })
  onProgress(0.8)
  const rowsOf = <T extends Float32Array | Uint8Array>(data: T, z0: number, z1: number) => data.slice(z0 * cells, z1 * cells) as T
  const biomeOf = (z0: number, z1: number) => {
    const { data, channels } = grids.biome
    const out = new Uint8Array((z1 - z0) * cells * channels)
    for (let c = 0; c < channels; c++) out.set((data as Uint8Array).subarray((c * cells + z0) * cells, (c * cells + z1) * cells), c * (z1 - z0) * cells)
    return out
  }
  await crew.each(
    cells,
    cells,
    // New land has no roads or monuments yet whose ground has to stay.
    (z0, z1) => ({ type: 'ground', seed: options.seed + 77, source: { heights: rowsOf(heights, z0, z1), slopes: rowsOf(slopes, z0, z1), toSea: rowsOf(toSea, z0, z1), topology: null, biome: biomeOf(z0, z1), biomeRes: cells } }),
    (done, z0, z1) => putRows(grids.splat, done as Uint8Array, z0, z1)
  )
  onProgress(1)
  return grids
}
