import type { MapDocument } from '../model/document'
import { heightOf } from '../model/grids'
import type { MapObject } from '../model/objects'

/** Objects further above or below the ground than this weren't standing on it. */
const STANDS = 6

export interface Area {
  x0: number
  z0: number
  x1: number
  z1: number
}

/** How high the ground was before the step that is open. */
export function heightBefore(document: MapDocument, x: number, z: number) {
  const { res } = document.grids.height
  const at = (v: number) => Math.min(1, Math.max(0, v / document.size + 0.5)) * (res - 1)
  const fx = at(x)
  const fz = at(z)
  const x0 = Math.min(res - 2, Math.floor(fx))
  const z0 = Math.min(res - 2, Math.floor(fz))
  const [a, b, c, d] = [document.before('height', x0, z0), document.before('height', x0 + 1, z0), document.before('height', x0, z0 + 1), document.before('height', x0 + 1, z0 + 1)]
  const top = a + (b - a) * (fx - x0)
  return heightOf(top + (c + (d - c) * (fx - x0) - top) * (fz - z0))
}

/** What stands on the ground goes up and down with it. For inside a step that changed the land. */
export function carryObjects(document: MapDocument, area: Area) {
  const moved: MapObject[] = []
  for (const object of document.objects.values()) {
    const [x, y, z] = object.position
    if (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1) continue
    const before = heightBefore(document, x, z)
    if (Math.abs(y - before) > STANDS) continue
    const by = document.heightAt(x, z) - before
    if (Math.abs(by) > 0.02) moved.push({ ...object, position: [x, y + by, z] })
  }
  if (moved.length) document.change('objects', moved)
}
