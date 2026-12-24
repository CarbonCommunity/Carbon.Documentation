import type { AssetClient } from '../../rust-files/client'
import type { PlacedPrefab, PrefabStamp } from '../../rust-files/world-rules'
import { carry, standing } from '../generate/spot'
import type { MapDocument } from '../model/document'

export const MONUMENT = /\/autospawn\/monument\//

/** What the game knows about how a monument stands on the land. */
export interface MonumentSeat {
  path: string
  /** The land that comes with it. A few have none. */
  stamp: PrefabStamp | null
  prefab: PlacedPrefab | null
}

export async function seatOf(client: AssetClient, path: string): Promise<MonumentSeat> {
  const [stamp, prefab] = await Promise.all([client.stamp(path).catch(() => null), client.placed(path).catch(() => null)])
  return { path, stamp, prefab }
}

/** How high it stands at a place: the way the game's generator does it, between the places where it has to touch the ground. */
export function seatHeight(document: MapDocument, { prefab }: MonumentSeat, x: number, z: number, turn: number) {
  if (prefab?.swims) return 0
  if (!prefab?.anchors.length) return document.heightAt(x, z)
  const stance = standing(turn)
  let sum = 0
  let low = -Infinity
  let high = Infinity
  for (const { at, extents, offset, radius } of prefab.anchors) {
    const [ax, ay, az] = carry(stance, at)
    const height = document.heightAt(x + ax, z + az)
    let [least, most] = [height, height]
    for (const [ox, oz] of radius > 0 ? [[-radius, 0], [radius, 0], [0, -radius], [0, radius]] : []) {
      const near = document.heightAt(x + ax + ox, z + az + oz)
      least = Math.min(least, near)
      most = Math.max(most, near)
    }
    sum += height - ay
    low = Math.max(low, most - offset - extents - ay)
    high = Math.min(high, least - offset + extents - ay)
  }
  // Land the game would never put it on: the middle of it all is as good as it gets.
  const middle = sum / prefab.anchors.length
  if (high < low) return middle
  // Nothing of it belongs right at the water line.
  if (high > 1 && low < 1) low = 1
  return Math.min(high, Math.max(low, middle))
}
