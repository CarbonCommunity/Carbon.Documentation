import { packBlock, unpackBlock } from './lz4'
import type { PackDone, PackJob } from './pack-worker'

/** More than this mostly wait for the one that hands out the work. */
const MOST = 6

/** Packs and unpacks the blocks of a map file on several cores. The blocks have nothing to do with each other. */
export class PackCrew {
  private readonly idle: Worker[] = []
  private readonly all: Worker[] = []
  private readonly waiting: ((worker: Worker) => void)[] = []
  /** How many blocks are worth having under way. */
  readonly depth: number

  constructor() {
    // Half of them: the others are mostly the second threads of the same cores, and the page wants to go on too.
    const count = Math.min(MOST, (navigator.hardwareConcurrency || 1) >> 1)
    try {
      for (let i = 0; i < count && count > 1; i++) this.all.push(new Worker(new URL('./pack-worker.ts', import.meta.url), { type: 'module', name: 'map-pack' }))
    } catch {
      // A browser that doesn't let a worker have workers. Then it is done here.
    }
    this.idle.push(...this.all)
    this.depth = Math.max(1, this.all.length * 2)
  }

  /** The buffer of the bytes is gone after this. */
  pack(bytes: Uint8Array): Promise<{ bytes: Uint8Array; isPacked: boolean }> {
    return this.run({ bytes })
  }

  /** A copy of its own, as only whole buffers can be handed over. */
  async unpack(bytes: Uint8Array, size: number) {
    return (await this.run({ bytes: bytes.slice(), size })).bytes
  }

  private async run(job: PackJob) {
    if (!this.all.length) return here(job)
    const worker = this.idle.pop() ?? (await new Promise<Worker>((resolve) => this.waiting.push(resolve)))
    const done = await new Promise<PackDone>((resolve) => {
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = (event) => resolve({ problem: event.message || 'There wasn’t enough memory for this map.' })
      worker.postMessage(job, [job.bytes.buffer as ArrayBuffer])
    })
    const next = this.waiting.shift()
    if (next) next(worker)
    else this.idle.push(worker)
    if ('problem' in done) throw new Error(done.problem)
    return done
  }

  stop() {
    for (const worker of this.all) worker.terminate()
  }
}

function here({ bytes, size }: PackJob) {
  if (size === undefined) {
    const packed = packBlock(bytes)
    return { bytes: packed?.slice() ?? bytes, isPacked: !!packed }
  }
  const out = new Uint8Array(size)
  unpackBlock(bytes, out, 0)
  return { bytes: out, isPacked: false }
}
