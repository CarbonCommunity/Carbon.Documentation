import type { MapDocument } from '../model/document'
import { shortOf } from '../model/grids'

/** Places looked at along each side of the map. */
const SIDE = 256
/** Ships need this much water under them (m). */
const DEEP = -8

/** How much of the map is deep water that ships can get to from outside, 0 to 1. */
export async function seaAround({ grids: { height } }: MapDocument, breathe: () => Promise<void> | undefined) {
  const { res, data } = height
  const deep = shortOf(DEEP)
  const isSea = new Uint8Array(SIDE * SIDE)
  const at = (i: number) => Math.round(((i + 0.5) / SIDE) * (res - 1))
  for (let z = 0; z < SIDE; z++) for (let x = 0; x < SIDE; x++) isSea[z * SIDE + x] = data[at(z) * res + at(x)] < deep ? 1 : 0
  await breathe()
  const left: number[] = []
  let count = 0
  const reach = (i: number) => {
    if (!isSea[i]) return
    isSea[i] = 0
    count++
    left.push(i)
  }
  for (let i = 0; i < SIDE; i++) for (const k of [i, (SIDE - 1) * SIDE + i, i * SIDE, i * SIDE + SIDE - 1]) reach(k)
  for (let i = left.pop(); i !== undefined; i = left.pop()) {
    const x = i % SIDE
    if (x > 0) reach(i - 1)
    if (x < SIDE - 1) reach(i + 1)
    if (i >= SIDE) reach(i - SIDE)
    if (i < SIDE * (SIDE - 1)) reach(i + SIDE)
  }
  return count / (SIDE * SIDE)
}
