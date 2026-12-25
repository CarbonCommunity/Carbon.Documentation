import * as THREE from 'three'
import type { TerrainField } from './terrain-field'

/** Cells along each side of the map. */
const CELLS = 1024
/** The topology the game has the sea at: Ocean and Oceanside. */
const OCEAN = (1 << 7) | (1 << 8)
/** The sea goes on for this many cells under its shores, so it always ends below the ground and never in the open. */
const MARGIN = 2
/** The wet ground along the sea turns dry over this many cells to either side of where the sea ends. */
const SOFT = 3
/** How far below the sea something has to be to count (m). */
const LEAST = 0.01

/**
 * Where the sea is. Land can be lower than it and still be dry, such as the floor of a canyon: the game only has water
 * where the topology says so. Whatever the sea can run into from the edge of the map counts as well,
 * so a channel that was only just dug isn't dry until someone paints its topology.
 */
export class SeaMask {
  private readonly wet = new Uint8Array(CELLS * CELLS).fill(255)
  readonly texture = new THREE.DataTexture(this.wet, CELLS, CELLS, THREE.RedFormat, THREE.UnsignedByteType)

  /** The same without hard edges, for the look of the ground. */
  private readonly damp = new Uint8Array(CELLS * CELLS).fill(255)
  readonly dampTexture = new THREE.DataTexture(this.damp, CELLS, CELLS, THREE.RedFormat, THREE.UnsignedByteType)

  constructor(private readonly field: TerrainField) {
    this.dampTexture.name = 'Damp ground'
    this.dampTexture.magFilter = this.dampTexture.minFilter = THREE.LinearFilter
    this.dampTexture.unpackAlignment = 1
    this.dampTexture.needsUpdate = true
    this.texture.name = 'Sea'
    this.texture.magFilter = this.texture.minFilter = THREE.NearestFilter
    this.texture.unpackAlignment = 1
    this.texture.needsUpdate = true
  }

  has(x: number, z: number) {
    const { position, size } = this.field
    const cx = Math.floor(((x - position[0]) / size[0]) * CELLS)
    const cz = Math.floor(((z - position[2]) / size[2]) * CELLS)
    return cx < 0 || cz < 0 || cx >= CELLS || cz >= CELLS || this.wet[cz * CELLS + cx] > 0
  }

  /** Looks at the whole map again. Without topology there is no telling, and the sea is everywhere. */
  refresh() {
    const { heights, heightRes, oceanLevel, topology, topologyRes } = this.field
    const { wet } = this
    if (!heights || !topology) return
    const count = CELLS * CELLS
    const low = new Uint8Array(count)
    const sea = new Uint8Array(count)
    const stack: number[] = []
    const level = oceanLevel - LEAST
    /** The first and last place in a grid that a cell is over. */
    const spans = (res: number, last: number) => Array.from({ length: CELLS }, (_, i) => [Math.min(last, Math.floor((i * res) / CELLS)), Math.min(last, Math.max(Math.floor((i * res) / CELLS), Math.ceil(((i + 1) * res) / CELLS) - 1))])
    const high = spans(heightRes - 1, heightRes - 1)
    const kinds = spans(topologyRes, topologyRes - 1)
    for (let z = 0, i = 0; z < CELLS; z++) {
      const [hz0, hz1] = high[z]
      const [tz0, tz1] = kinds[z]
      for (let x = 0; x < CELLS; x++, i++) {
        const [hx0, hx1] = high[x]
        // The corners are enough: a cell is a few metres.
        if (heights[hz0 * heightRes + hx0] >= level && heights[hz1 * heightRes + hx1] >= level && heights[hz0 * heightRes + hx1] >= level && heights[hz1 * heightRes + hx0] >= level) continue
        low[i] = 1
        const [tx0, tx1] = kinds[x]
        const isOcean = (topology[tz0 * topologyRes + tx0] | topology[tz1 * topologyRes + tx1] | topology[tz0 * topologyRes + tx1] | topology[tz1 * topologyRes + tx0]) & OCEAN
        if (isOcean) sea[i] = 255
        else if (x === 0 || z === 0 || x === CELLS - 1 || z === CELLS - 1) stack.push(i)
      }
    }
    // From the edge inwards, also through what the topology has as the sea already.
    for (let i = 0; i < CELLS; i++) for (const edge of [i, (CELLS - 1) * CELLS + i, i * CELLS, i * CELLS + CELLS - 1]) if (low[edge]) stack.push(edge)
    while (stack.length) {
      const i = stack.pop()!
      if (low[i] !== 1) continue
      low[i] = 2
      sea[i] = 255
      const x = i % CELLS
      if (x > 0 && low[i - 1] === 1) stack.push(i - 1)
      if (x < CELLS - 1 && low[i + 1] === 1) stack.push(i + 1)
      if (i >= CELLS && low[i - CELLS] === 1) stack.push(i - CELLS)
      if (i < count - CELLS && low[i + CELLS] === 1) stack.push(i + CELLS)
    }
    // Wider by the margin, first along the rows and then along the columns.
    const rows = new Uint8Array(count)
    for (let i = 0; i < count; i++) {
      if (!sea[i]) continue
      const x = i % CELLS
      rows.fill(255, i - Math.min(x, MARGIN), i + Math.min(CELLS - 1 - x, MARGIN) + 1)
    }
    wet.set(rows)
    for (let by = 1; by <= MARGIN; by++) {
      for (let i = by * CELLS; i < count; i++) if (rows[i]) wet[i - by * CELLS] = 255
      for (let i = count - by * CELLS - 1; i >= 0; i--) if (rows[i]) wet[i + by * CELLS] = 255
    }
    this.texture.needsUpdate = true
    this.soften()
  }

  /** Averages of the cells around each, along the rows and then along the columns. */
  private soften() {
    const { wet, damp } = this
    const rows = new Uint8Array(wet.length)
    const last = CELLS - 1
    const along = (from: Uint8Array, to: Uint8Array, step: number, line: number) => {
      for (let j = 0; j < CELLS; j++) {
        const start = j * line
        let sum = 0
        for (let i = -SOFT; i <= SOFT; i++) sum += from[start + Math.max(0, i) * step]
        for (let i = 0; i < CELLS; i++) {
          to[start + i * step] = sum / (SOFT * 2 + 1)
          sum += from[start + Math.min(last, i + SOFT + 1) * step] - from[start + Math.max(0, i - SOFT) * step]
        }
      }
    }
    along(wet, rows, 1, CELLS)
    along(rows, damp, CELLS, 1)
    this.dampTexture.needsUpdate = true
  }
}
