import type { Rect } from '../model/grids'

/** More cells than this don't go into one piece, so there is a chance to stop between two. */
const MOST = 512 * 512

/** Remembers which squares of a grid changed. A long stroke across the map then only costs what it touched. */
export class DirtyTiles {
  private readonly side: number
  private readonly flags: Uint8Array
  /** The squares anything is in. */
  private area: Rect | null = null

  constructor(private readonly res: number) {
    this.side = Math.ceil(res / 64)
    this.flags = new Uint8Array(this.side * this.side)
  }

  get isEmpty() {
    return !this.area
  }

  mark({ x0, z0, x1, z1 }: Rect) {
    const from = { x0: Math.max(0, x0 >> 6), z0: Math.max(0, z0 >> 6), x1: Math.min(this.side - 1, x1 >> 6), z1: Math.min(this.side - 1, z1 >> 6) }
    for (let z = from.z0; z <= from.z1; z++) this.flags.fill(1, z * this.side + from.x0, z * this.side + from.x1 + 1)
    const { area } = this
    if (!area) this.area = from
    else {
      area.x0 = Math.min(area.x0, from.x0)
      area.z0 = Math.min(area.z0, from.z0)
      area.x1 = Math.max(area.x1, from.x1)
      area.z1 = Math.max(area.z1, from.z1)
    }
  }

  has({ x0, z0, x1, z1 }: Rect) {
    const { area } = this
    return !!area && x0 >> 6 <= area.x1 && x1 >> 6 >= area.x0 && z0 >> 6 <= area.z1 && z1 >> 6 >= area.z0
  }

  /** Hands out all that changed in a few large pieces. Ends early once `isLate` says so, and keeps the rest. */
  take(work: (rect: Rect) => void, isLate: () => boolean = () => false) {
    const { area, flags, side, res } = this
    if (!area) return
    for (let z = area.z0; z <= area.z1; z++) {
      for (let x = area.x0; x <= area.x1; x++) {
        if (!flags[z * side + x]) continue
        let right = x
        while (right < area.x1 && flags[z * side + right + 1]) right++
        let bottom = z
        const isFull = (row: number) => {
          for (let k = x; k <= right; k++) if (!flags[row * side + k]) return false
          return true
        }
        while (bottom < area.z1 && (right - x + 1) * (bottom - z + 2) * 4096 <= MOST && isFull(bottom + 1)) bottom++
        for (let row = z; row <= bottom; row++) flags.fill(0, row * side + x, row * side + right + 1)
        work({ x0: x * 64, z0: z * 64, x1: Math.min(res, (right + 1) * 64) - 1, z1: Math.min(res, (bottom + 1) * 64) - 1 })
        if (isLate()) {
          area.z0 = z
          return
        }
        x = right
      }
    }
    this.area = null
  }
}
