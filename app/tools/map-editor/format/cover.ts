import type { FileMap } from './world-file'

/**
 * The game writes the heights twice: `terrain` is the ground people stand on, and `height` is that with the big
 * rocks on it, smoothed over. The editor works on the ground, and this is how much higher the other one is.
 */
export interface Cover {
  cells: Uint32Array
  above: Int16Array
}

const shorts = (bytes: Uint8Array) => (bytes.byteOffset % 2 ? new Int16Array(bytes.slice().buffer) : new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1))

/** Null when both are the same, as in most maps people made. */
export function coverOf(maps: FileMap[]): Cover | null {
  const ground = maps.find((x) => x.name === 'terrain')?.data
  const other = maps.find((x) => x.name === 'height')?.data
  if (!ground?.length || ground.length !== other?.length) return null
  const from = shorts(ground)
  const to = shorts(other)
  let count = 0
  for (let i = 0; i < from.length; i++) if (from[i] !== to[i]) count++
  if (!count) return null
  const cells = new Uint32Array(count)
  const above = new Int16Array(count)
  let at = 0
  for (let i = 0; i < from.length; i++) {
    if (from[i] === to[i]) continue
    cells[at] = i
    // Wraps around if it has to, and back again when it is added.
    above[at++] = to[i] - from[i]
  }
  return { cells, above }
}

/** The second heights again. Where the land was changed, the rocks went with it. */
export function covered(ground: Int16Array, { cells, above }: Cover): Uint8Array {
  const out = ground.slice()
  for (let i = 0; i < cells.length; i++) out[cells[i]] += above[i]
  return new Uint8Array(out.buffer)
}
