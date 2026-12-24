import type { Vec3 } from '../format/world-file'
import type { MapDocument, MapPathItem } from '../model/document'
import type { Prefabs } from '../model/prefabs'
import { distance, flatDistance, isLoop, routeKind } from '../model/routes'

/** Closer than this, two points are the same one (m). */
const SAME = 0.05
/** A track that goes on after less than this was meant to be whole (m)... */
const GAP = 25
/** ...and below this trains get across. The game's own tracks end up to this far from the one they join. */
const JOINT = 0.75
/** Track that was laid with prefabs, and monuments with tracks of their own. */
const LAID = /\/train_tracks?\/|\/train_tunnels\/|\/autospawn\/monument\/|bridge/
/** How far a monument's tracks may reach. */
const MONUMENT = 170

/** Where a railway stops short of the next one that goes on the same way, with nothing laid in between. */
export async function findGaps(document: MapDocument, prefabs: Prefabs, breathe: () => Promise<void> | undefined) {
  const rails = [...document.paths.values()].filter((x) => routeKind(x) === 'rail' && x.nodes.length > 1)
  const ends = rails.flatMap((path) => (isLoop(path.nodes) ? [] : [{ path, at: path.nodes[0], from: path.nodes[1] }, { path, at: path.nodes.at(-1)!, from: path.nodes.at(-2)! }]))
  const gaps: { a: Vec3; b: Vec3 }[] = []
  for (const end of ends) {
    await breathe()
    if (rails.some((x) => x !== end.path && x.nodes.some((node) => distance(node, end.at) < JOINT))) continue
    const next = ends.filter((x) => x.path !== end.path && isAhead(end, x) && isAhead(x, end)).sort((a, b) => flatDistance(a.at, end.at) - flatDistance(b.at, end.at))[0]
    // Both ends see each other: one of them is enough.
    if (next && !gaps.some((x) => x.a === next.at && x.b === end.at)) gaps.push({ a: end.at, b: next.at })
  }
  if (!gaps.length) return []
  const isLaid = new Set<number>()
  let i = 0
  for (const { prefab, position } of document.objects.values()) {
    if (!(++i & 1023)) await breathe()
    const path = prefabs.pathOf(prefab) ?? ''
    if (!LAID.test(path)) continue
    const reach = path.includes('/monument/') ? MONUMENT : 30
    gaps.forEach(({ a, b }, k) => {
      if (Math.min(flatDistance(position, a), flatDistance(position, b)) < reach) isLaid.add(k)
    })
  }
  return gaps.filter((_, k) => !isLaid.has(k))
}

interface End {
  at: Vec3
  from: Vec3
}

/** Whether a track would get to another end by going straight on. */
function isAhead({ at, from }: End, { at: to }: End) {
  const gap = flatDistance(at, to)
  if (gap < JOINT || gap > GAP || Math.abs(at[1] - to[1]) > 4) return false
  const long = flatDistance(at, from) || 1
  return ((at[0] - from[0]) * (to[0] - at[0]) + (at[2] - from[2]) * (to[2] - at[2])) / long / gap > 0.9
}

/** Roads, rivers and tracks with the same point twice in a row. */
export const doubledIn = (document: MapDocument) =>
  [...document.paths.values()].flatMap((path) => {
    const kind = routeKind(path)
    const at = kind === 'other' || kind === 'powerline' ? [] : path.nodes.filter((x, i) => i && distance(x, path.nodes[i - 1]) < SAME)
    return at.length ? [{ path, at }] : []
  })

export const withoutDoubled = (path: MapPathItem): MapPathItem => ({ ...path, nodes: path.nodes.filter((x, i) => !i || distance(x, path.nodes[i - 1]) >= SAME) })
