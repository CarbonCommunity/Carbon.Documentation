import type { PrefabStamp, WorldRules } from '../../rust-files/world-rules'
import { prefabsIn, wantedOf, type WorldParts } from './world'

/** How many are read at once ahead of time. What is asked for right now shouldn't wait behind many others. */
const AHEAD = 2

/** Reads what monuments do to the land while the land itself is still being made. They take longer to read than to place. */
export function stampsAhead(parts: WorldParts, { rules, prefabs }: WorldRules, size: number, read: (path: string) => Promise<PrefabStamp | null>, signal: AbortSignal) {
  const known = new Map<string, Promise<PrefabStamp | null>>()
  const ask = (path: string) => {
    let stamp = known.get(path)
    if (!stamp) known.set(path, (stamp = read(path).catch(() => null)))
    return stamp
  }

  const next = new Set(wantedOf(rules, parts)
    .filter((x) => /^PlaceMonuments/.test(x.script) && size >= (x.data.MinWorldSize ?? 0))
    .flatMap((x) => prefabsIn(x.data.ResourceFolder, x, prefabs))
    .filter((x) => size >= x.minWorldSize)
    .map((x) => x.path)).values()
  const go = async () => {
    for (const path of next) {
      if (signal.aborted) return
      await ask(path)
    }
  }
  for (let i = 0; i < AHEAD; i++) void go()
  return ask
}
