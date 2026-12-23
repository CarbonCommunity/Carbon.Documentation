import type { Catalog } from '../rust-files/catalog'
import { folderOf, stemOf } from './kinds'

/** Players have no body of their own in the files: they are what they wear. */
const BODY = 'assets/prefabs/clothes/suit.hazmat/hazmat_suit.prefab'
/** Has the bones players used to have, for the clips that were made for those. */
const MANNEQUIN = 'assets/prefabs/clothes/suit.hazmat/clothing_mannequin/models/clothing_mannequin_skinned_test.fbx'
export const HANDS = 'assets/prefabs/clothes/suit.hazmat/suit.hazmat.viewmodel.prefab'
const MOST = 30

const isEffect = (path: string) => /\/(fx|effects)\//.test(path)

/** Everything a clip could be shown on. */
export const modelsOf = ({ paths }: Catalog) => [...new Set([...paths.model, ...paths.prefab.filter((x) => !isEffect(x))])]

/** How well a model's name goes with a clip's, as in v_ak47u for v_ak47u@reload and tiger for tiger_idle. Less is better. */
function rankFor(clip: string) {
  const name = stemOf(clip)
  const whole = name.split('@')[0]
  const [word] = name.replace(/^(3p|v|w)_/, '').split(/[@_ .-]/)
  return (path: string) => {
    const stem = stemOf(path)
    const isNamed = stem.startsWith(whole) ? 0 : stem.replace(/^(v|w)_/, '').startsWith(word) ? 1 : 2
    // Files with nothing but clips in them only have bones.
    const isClips = /anim|@/.test(path.slice(folderOf(clip).split('/').slice(0, 3).join('/').length)) ? 3 : 0
    return (isNamed + isClips) * 100 + stem.length
  }
}

/** What a clip is probably made for, the likeliest first: itself, then what is near it. */
export function candidatesFor(catalog: Catalog, path: string): string[] {
  const { model, prefab } = catalog.paths
  const out = new Set<string>()
  if (model.includes(path)) out.add(path)
  if (path.includes('/player/')) out.add(BODY).add(MANNEQUIN)
  if (/_gestures\/|v_unarmed/.test(path)) out.add(HANDS)
  const all = modelsOf(catalog)
  const rank = rankFor(path)
  const near = new Map<string, number>()
  let folder = folderOf(path)
  for (let level = 0; folder.split('/').length > 4; level++) {
    for (const x of all) {
      if (x !== path && x.startsWith(folder) && !near.has(x)) near.set(x, rank(x) + level * 50)
    }
    folder = folder.replace(/[^/]+\/$/, '')
  }
  for (const [x] of [...near].sort((a, b) => a[1] - b[1]).slice(0, MOST)) out.add(x)
  const known = new Set(prefab)
  return [...out, HANDS, BODY, MANNEQUIN].filter((x, i, list) => list.indexOf(x) === i && (known.has(x) || model.includes(x)))
}
