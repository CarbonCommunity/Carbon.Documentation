import { markRaw } from 'vue'
import { type Landform, type LandformId, LANDFORMS, STAMP, type Stamp, type StampMode } from '../terrain/landforms'
import { keep, kept } from './storage'

/** A stamp made by someone, with what it starts out with. */
export interface OwnStamp {
  stamp: Stamp
  radius: number
  height: number
  mode: StampMode
  fade: number
  paints: boolean
}

const KEY = 'stamps'
/** Each takes up about a megabyte in the browser. */
const MOST = 24

let worker: Worker | null = null
let queue: Promise<unknown> = Promise.resolve()

/** Shapes are made next to the page, so nothing stops while rain runs over them. */
export function landformOf(id: LandformId, seed: number, res = STAMP): Promise<Stamp> {
  const made = queue.then(
    () =>
      new Promise<Stamp>((resolve, reject) => {
        worker ??= new Worker(new URL('../terrain/landform-worker.ts', import.meta.url), { type: 'module', name: 'landforms' })
        worker.onmessage = ({ data }) => resolve(data)
        worker.onerror = (event) => reject(new Error(event.message))
        worker.postMessage({ id, seed, res })
      })
  )
  queue = made.catch(() => {})
  return made
}

/** The shapes land can be stamped with, and how the one that is picked is set. */
export class Stamps {
  picked = 'mountain'
  seed = 1
  /** Null while it is being made. */
  shape: Stamp | null = null
  version = 0
  radius = 260
  height = 170
  turn = 0
  mode: StampMode = 'add'
  fade = 0.2
  isFlipped = false
  standsOnSea = false
  base = 0
  isFilled = true
  paints = true
  varies = false
  /** The next drag takes land from the map. */
  isCopying = false
  mine: OwnStamp[] = []
  private isLoaded = false

  /** Has the one that was picked last ready. */
  async start() {
    if (!this.isLoaded) {
      this.isLoaded = true
      try {
        const found = await kept<OwnStamp[]>(KEY)
        if (found?.length) this.mine = [...this.mine, ...found.map(markRaw)]
      } catch {
        // Without storage there are only the built-in ones.
      }
    }
    if (this.shape) return
    const own = this.mine.find((x) => x.stamp.id === this.picked)
    if (own) return this.show(own.stamp)
    if (!LANDFORMS.some((x) => x.id === this.picked)) return this.pick(LANDFORMS[0])
    await this.make()
  }

  private show(stamp: Stamp) {
    this.shape = markRaw(stamp)
    this.version++
  }

  async pick({ id, radius, height, mode, base }: Landform) {
    Object.assign(this, { picked: id, radius, height, mode, fade: 0.2, isFlipped: false, standsOnSea: base !== undefined, base: base ?? 0, isCopying: false, shape: null })
    await this.make()
  }

  private async make() {
    const { picked, seed } = this
    const stamp = await landformOf(picked as LandformId, seed)
    if (this.picked === picked && this.seed === seed) this.show(stamp)
  }

  /** The same kind of land in another shape. */
  async again() {
    if (!LANDFORMS.some((x) => x.id === this.picked)) return
    this.seed = Math.floor(Math.random() * 1e6)
    await this.make()
  }

  use({ stamp, radius, height, mode, fade, paints }: OwnStamp) {
    Object.assign(this, { picked: stamp.id, radius, height, mode, fade, paints, isFlipped: false, standsOnSea: false, isCopying: false })
    this.show(stamp)
  }

  add(stamp: Stamp, how: Omit<OwnStamp, 'stamp'>) {
    const own = markRaw({ stamp: markRaw(stamp), ...how })
    this.mine = [own, ...this.mine].slice(0, MOST)
    this.use(own)
    this.turn = 0
    this.save()
  }

  remove(id: string) {
    this.mine = this.mine.filter((x) => x.stamp.id !== id)
    this.save()
    if (this.picked === id) void this.pick(LANDFORMS[0])
  }

  private save() {
    // The copy only matters for the next visit.
    keep(KEY, [...this.mine]).catch(() => {})
  }
}
