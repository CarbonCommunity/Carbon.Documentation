import { prefabId } from '../server/protocol'
import { nameOf } from './kinds'

/** Every prefab's ID as text. Working them all out takes a moment, so only once someone looks for one. */
let ids: { paths: string[]; byPath: Map<string, string> } | null = null

/** The prefabs whose ID starts with these digits. `all` are the prefabs of the open files. */
export function searchId(all: string[], paths: string[], digits: string): string[] {
  if (ids?.paths !== all) ids = { paths: all, byPath: new Map(all.map((x) => [x, String(prefabId(x))])) }
  const { byPath } = ids
  return paths.filter((x) => byPath.get(x)?.startsWith(digits))
}

/** Paths with every word in them. Those with exactly that name come first, then those with all of them in it. */
export function search(paths: string[], query: string): string[] {
  const words = query.toLowerCase().replaceAll('\\', '/').split(/\s+/).filter(Boolean)
  if (!words.length) return paths
  const whole = words.join(' ')
  const exact: string[] = []
  const first: string[] = []
  const rest: string[] = []
  for (const path of paths) {
    if (!words.every((x) => path.includes(x))) continue
    const name = nameOf(path)
    ;(name === whole || name.replace(/\.[^.]+$/, '') === whole ? exact : words.every((x) => name.includes(x)) ? first : rest).push(path)
  }
  return [...exact, ...first, ...rest]
}
