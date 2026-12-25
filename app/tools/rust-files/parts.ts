import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import { mat4Inverse, mat4FromTRS, mat4Multiply, type RenderItem, type TemplateData } from './unity/scene-extract'
import { readZones, type Zone } from './zones'

/** A prefab inside another one, and where. */
export interface PrefabPart {
  path: string
  /** Column-major 4x4, relative to the prefab it is in. */
  matrix: number[]
  /** Of several for the same spot, the one for these biomes (TerrainBiome bits), going by the place `at`. */
  biome?: number
  at?: [number, number, number]
}

export interface PrefabParts {
  parts: PrefabPart[]
  /** What is drawn but has no prefab of its own, by name. */
  lost: { name: string; count: number }[]
}

interface Source {
  db: AssetSource
  paths: string[]
  prefabRoot(path: string): Promise<{ file: AssetFile; root: AssetObject } | null>
  prefab(path: string, withSkinned?: boolean): Promise<TemplateData | null>
}

const MODDING = 'assets/bundled/prefabs/modding/'
const VOLUMES = `${MODDING}volumes_and_triggers/`
const RADIATION = ['minimal', 'low', 'med', 'high']
/** How much of a prefab has to be there for it to be that one. Some of it is often taken out. */
const ENOUGH = 0.6
const LEVEL_STANDIN = 100
/** Metres a thing may be off and still be the same. */
const NEAR = 0.04
/** Prefabs whose names go on after that of a mesh. */
const MOST_LONGER = 24
/** Prefabs that are looked into because their names have words of a mesh in them. */
const MOST_ALIKE = 24

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.prefab$/, '')

/** "Crate_A (3)" and "crate_a_LOD0" are both named after crate_a. */
function namesFrom(name: string) {
  const plain = name.toLowerCase().replace(/(\s*\(\d+\)|\(clone\))+$/, '').trim()
  return [...new Set([plain, plain.replace(/[_ ]?lod_?\d+$/, ''), plain.replace(/[_ ]\d+$/, '')])].filter(Boolean)
}

const wordsOf = (name: string) => name.split(/[^a-z0-9]+/).flatMap((x) => (x.length > 2 ? [x.replace(/s$/, '')] : []))

function isSame(a: ArrayLike<number>, b: ArrayLike<number>) {
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i] - b[i]) > (i >= 12 ? NEAR : 0.015 * Math.max(1, Math.abs(a[i])))) {
      return false
    }
  }
  return true
}

/**
 * Finds the prefabs a prefab was put together from. The game's files don't tell, but objects keep the name of the
 * prefab they came from. One counts once most of what it draws is there too, in the same places.
 */
export async function findParts(source: Source, path: string): Promise<PrefabParts> {
  const template = await source.prefab(path, true)
  const nodes = template?.nodes
  if (!template || !nodes) {
    return { parts: [], lost: [] }
  }
  const items = template.items.filter((x) => x.lodLevel < LEVEL_STANDIN)
  const byName = new Map<string, string[]>()
  for (const each of source.paths) {
    if (each !== path) {
      const name = fileName(each)
      byName.set(name, [...(byName.get(name) ?? []), each])
    }
  }

  const matrices = nodes.map(() => new Float64Array(16))
  nodes.forEach(({ parent, position: p, rotation: q, scale: s }, i) => {
    const own = mat4FromTRS({ x: p[0], y: p[1], z: p[2] }, { x: q[0], y: q[1], z: q[2], w: q[3] }, { x: s[0], y: s[1], z: s[2] })
    matrices[i] = (parent < 0 ? own : mat4Multiply(matrices[parent], own)) as typeof matrices[0]
  })
  /** What is there, by its mesh and the metre it is in. */
  const places = new Map<string, number[]>()
  items.forEach(({ mesh, matrix }, i) => {
    const key = `${mesh}|${matrix.slice(12, 15).map(Math.floor).join('|')}`
    const list = places.get(key)
    if (list) {
      list.push(i)
    } else {
      places.set(key, [i])
    }
  })
  const isFound = new Uint8Array(items.length)
  const parts: PrefabPart[] = []
  /** Objects a part brings all of: what else they do comes with it. */
  const taken = new Set<bigint>()

  /** The same thing in the same place, of those that aren't part of anything yet. */
  const hit = (mesh: string, at: ArrayLike<number>, without: Set<number>) => {
    const sides = [12, 13, 14].map((i) => [...new Set([Math.floor(at[i] - NEAR), Math.floor(at[i] + NEAR)])])
    for (const x of sides[0]) {
      for (const y of sides[1]) {
        for (const z of sides[2]) {
          const found = places.get(`${mesh}|${x}|${y}|${z}`)?.find((i) => !isFound[i] && !without.has(i) && isSame(items[i].matrix, at))
          if (found !== undefined) {
            return found
          }
        }
      }
    }
  }

  const meshNames = new Map<string, Promise<string>>()
  const meshName = (mesh: string) => {
    let pending = meshNames.get(mesh)
    if (!pending) {
      pending = source.db.resolveKey(mesh).then((x) => (x ? source.db.nameOf(x) : '')).then((x) => x.slice(x.lastIndexOf('/') + 1).replace(/\.(fbx|obj|mesh|asset|prefab|blend)$/i, '')).catch(() => '')
      meshNames.set(mesh, pending)
    }
    return pending
  }

  /**
   * What of a prefab is there with its root in this place. The game's files keep much of it, like the weeds of a road,
   * far away from the rest in the tree, so it goes by where things are. With only a few of them it still is that prefab
   * when what it is named after is there: doors are often taken out of their frames.
   */
  const match = async (candidate: TemplateData, matrix: ArrayLike<number>, name: string) => {
    const own = candidate.items.filter((x) => x.lodLevel < LEVEL_STANDIN)
    const found = new Set<number>()
    const there: string[] = []
    for (const item of own) {
      const at = hit(item.mesh, mat4Multiply(matrix as Float64Array, item.matrix as unknown as Float64Array), found)
      if (at !== undefined) {
        found.add(at)
        there.push(item.mesh)
      }
    }
    if (!found.size) {
      return null
    }
    if (found.size >= own.length * ENOUGH) {
      return found
    }
    const isMain = async (mesh: string) => namesFrom(await meshName(mesh)).includes(name)
    for (const mesh of new Set(there)) {
      if (await isMain(mesh)) {
        return found
      }
    }
    return null
  }
  const look = (i: number) => (items[i].materials ?? []).join()
  /** The one that covers the most. Of the same shape in several colors, the right one. */
  const best = async (candidates: string[], place: (candidate: TemplateData) => ArrayLike<number> | null) => {
    let most = { path: '', score: 0, found: new Set<number>(), matrix: [] as ArrayLike<number>, choosesItself: false }
    for (const each of candidates) {
      const candidate = await source.prefab(each, true).catch(() => null)
      const matrix = candidate && place(candidate)
      const found = matrix && (await match(candidate!, matrix, fileName(each)))
      if (!found) {
        continue
      }
      const choosesItself = candidate!.items.some((x) => x.biome)
      const looks = new Set(candidate!.items.map((x) => (x.materials ?? []).join()))
      // What isn't there would be too much.
      const extra = 1 - found.size / candidate!.items.length
      const score = found.size + [...found].filter((i) => looks.has(look(i))).length / (found.size + 1) - extra * 0.5
      if (score > most.score) {
        most = { path: each, score, found, matrix: matrix!, choosesItself }
      }
    }
    return most.path ? most : null
  }
  const take = ({ path: name, found, matrix, choosesItself }: { path: string; found: Set<number>; matrix: ArrayLike<number>; choosesItself: boolean }) => {
    const { biome, biomeCenter } = items[found.values().next().value!]
    parts.push({ path: name, matrix: Array.from(matrix), ...(biome && !choosesItself ? { biome, at: biomeCenter } : {}) })
    for (const i of found) {
      isFound[i] = 1
    }
  }

  // The largest first, as a small one can be a part of it. Those are looked at again once some of it was taken.
  const claims: { node: number; candidates: string[]; size: number }[] = []
  for (let i = 1; i < nodes.length; i++) {
    const { path: at } = nodes[i]
    const candidates = [...new Set(namesFrom(at.slice(at.lastIndexOf('/') + 1)).flatMap((x) => byName.get(x) ?? []))]
    const found = candidates.length ? await best(candidates, () => matrices[i]) : null
    if (found) {
      claims.push({ node: i, candidates, size: found.found.size })
    }
  }
  claims.sort((a, b) => b.size - a.size || a.node - b.node)
  for (const { node, candidates } of claims) {
    const found = await best(candidates, () => matrices[node])
    if (found) {
      take(found)
      if (nodes[node].id !== undefined) {
        taken.add(nodes[node].id!)
      }
    }
  }

  // The rest may have been renamed. Its meshes are still named after their prefabs, or their prefabs after them.
  const names = [...byName.keys()].sort()
  const longer = (name: string) => {
    let [from, to] = [0, names.length]
    while (from < to) {
      const middle = (from + to) >> 1
      if (names[middle] < name) {
        from = middle + 1
      } else {
        to = middle
      }
    }
    const out: string[] = []
    for (let i = from; i < names.length && names[i].startsWith(name) && out.length < MOST_LONGER; i++) {
      if (/^[._ ]/.test(names[i].slice(name.length))) {
        out.push(...byName.get(names[i])!)
      }
    }
    return out
  }
  /** Prefabs that have words in common with a name. A rare word says more than one that many have. */
  const byWord = new Map<string, string[]>()
  for (const [name, list] of byName) {
    for (const word of new Set(wordsOf(name))) {
      byWord.set(word, [...(byWord.get(word) ?? []), ...list])
    }
  }
  const alikes = new Map<string, string[]>()
  const alike = (name: string) => {
    let out = alikes.get(name)
    if (!out) {
      const scores = new Map<string, number>()
      for (const word of new Set(wordsOf(name))) {
        const list = byWord.get(word) ?? []
        for (const each of list) {
          scores.set(each, (scores.get(each) ?? 0) + 1 / Math.log2(list.length + 2))
        }
      }
      alikes.set(name, (out = [...scores].sort((a, b) => b[1] - a[1]).slice(0, MOST_ALIKE).map(([each]) => each)))
    }
    return out
  }
  for (let i = 0; i < items.length; i++) {
    if (isFound[i]) {
      continue
    }
    const { mesh, matrix } = items[i]
    const place = (candidate: TemplateData) => {
      const inverse = mat4Inverse((candidate.items.find((x) => x.mesh === mesh)?.matrix ?? []) as unknown as Float64Array)
      return inverse && mat4Multiply(matrix as unknown as Float64Array, inverse)
    }
    const own = namesFrom(await meshName(mesh))
    const exact = [...new Set(own.flatMap((x) => byName.get(x) ?? []))]
    const found = (exact.length ? await best(exact, place) : null) ?? (own.length ? await best([...new Set(longer(own.at(-1)!))], place) : null) ?? (own.length ? await best(alike(own.at(-1)!), place) : null)
    if (found) {
      take(found)
    }
  }

  const lost = new Map<string, number>()
  const chains = new Set<number>()
  for (const [i, item] of items.entries()) {
    if (isFound[i] || item.isGlow || (item.lodChain >= 0 && chains.has(item.lodChain))) {
      continue
    }
    chains.add(item.lodChain)
    const name = namesFrom((await meshName(item.mesh)) || nameOfNode(item, nodes)).at(-1) ?? ''
    lost.set(name, (lost.get(name) ?? 0) + 1)
  }

  const root = await source.prefabRoot(path)
  const known = new Set(source.paths)
  for (const zone of root ? await readZones(source.db, root.file, root.root, path, { isWhole: true, skip: taken }) : []) {
    const part = await volumePart(source, zone, known)
    if (part) {
      parts.push(part)
    }
  }
  return { parts, lost: [...lost].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) }
}

const nameOfNode = ({ node }: RenderItem, nodes: NonNullable<TemplateData['nodes']>) => (node === undefined ? '' : nodes[node].path.slice(nodes[node].path.lastIndexOf('/') + 1))

/** The modding prefab that does what a volume of a monument does, pulled to its size. */
async function volumePart(source: Source, zone: Zone, known: Set<string>): Promise<PrefabPart | null> {
  const isBall = zone.shape === 'ball'
  if (!isBall && zone.shape !== 'box') {
    return null
  }
  let path = ''
  if (zone.kind === 'building') {
    path = `${VOLUMES}prevent_building_${isBall ? 'sphere' : 'cube'}.prefab`
  } else if (zone.kind === 'safe') {
    path = `${VOLUMES}${isBall ? 'safezonesphere' : 'safezoneoverridebox'}.prefab`
  } else if (zone.kind === 'radiation') {
    path = `${MODDING}radiation/radiation_${isBall ? '' : 'cube_'}${RADIATION[zone.level ?? 1] ?? 'low'}.prefab`
  } else if (zone.kind === 'light' && !isBall) {
    const names: Record<number, string> = { 1: 'underground', 2: 'building', 256: 'buildingdark', 512: 'buildingverydark', 1024: 'nosunlight', 32: 'traintunnles' }
    // Several at once: the most telling one.
    const type = [32, 1, 512, 256, 1024, 2].find((x) => (zone.level ?? 0) & x)
    path = type ? `${VOLUMES}environmentvolume${names[type]}.prefab` : ''
  }
  if (!path || !known.has(path)) {
    return null
  }
  const found = await source.prefabRoot(path)
  const own = found && (await readZones(source.db, found.file, found.root, path)).find((x) => x.kind === zone.kind)
  const inverse = own && mat4Inverse(own.matrix as unknown as Float64Array)
  return inverse ? { path, matrix: Array.from(mat4Multiply(zone.matrix as unknown as Float64Array, inverse)) } : null
}
