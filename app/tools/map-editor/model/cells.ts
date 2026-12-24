import type { Grid, Rect } from './grids'

/** Copies some cells of every layer. */
export function copyCells({ res, channels, data }: Grid, { x0, z0, x1, z1 }: Rect): Grid['data'] {
  const width = x1 - x0 + 1
  const height = z1 - z0 + 1
  const out = new (data.constructor as new (length: number) => Grid['data'])(width * height * channels)
  for (let c = 0; c < channels; c++) {
    for (let z = 0; z < height; z++) {
      const from = (c * res + z0 + z) * res + x0
      out.set(data.subarray(from, from + width), (c * height + z) * width)
    }
  }
  return out
}

/** Puts them back. */
export function putCells({ res, channels, data }: Grid, { x0, z0, x1, z1 }: Rect, from: Grid['data']) {
  const width = x1 - x0 + 1
  const height = z1 - z0 + 1
  for (let c = 0; c < channels; c++) {
    for (let z = 0; z < height; z++) data.set(from.subarray((c * height + z) * width, (c * height + z + 1) * width), (c * res + z0 + z) * res + x0)
  }
}

/** A square of a grid with this many cells along each side. Those at the far edges are smaller. */
export const squareOf = ({ res }: Grid, x: number, z: number, side: number): Rect => ({ x0: x * side, z0: z * side, x1: Math.min(res, (x + 1) * side) - 1, z1: Math.min(res, (z + 1) * side) - 1 })

/** What is handed to the copy beside the page, and kept in the browser, in one piece. */
const BLOCK = 256
const across = ({ res }: Grid) => Math.ceil(res / BLOCK)

export const blockCount = (grid: Grid) => across(grid) ** 2
export const blockRect = (grid: Grid, index: number) => squareOf(grid, index % across(grid), Math.floor(index / across(grid)), BLOCK)

/** Notes the blocks these cells are in. */
export function noteBlocks(blocks: Set<number>, grid: Grid, { x0, z0, x1, z1 }: Rect) {
  const count = across(grid)
  for (let z = Math.floor(z0 / BLOCK); z <= Math.floor(z1 / BLOCK); z++) for (let x = Math.floor(x0 / BLOCK); x <= Math.floor(x1 / BLOCK); x++) blocks.add(z * count + x)
}
