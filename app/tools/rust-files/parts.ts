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

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.prefab$/, '')

/** "Crate_A (3)" and "crate_a_LOD0" are both named after crate_a. */
function namesFrom(name: string) {
  const plain = name.toLowerCase().replace(/(\s*\(\d+\)|\(clone\))+$/, '').trim()
  return [...new Set([plain, plain.replace(/[_ ]?lod_?\d+$/, ''), plain.replace(/[_ ]\d+$/, '')])].filter(Boolean)
}

function isSame(a: ArrayLike<number>, b: ArrayLike<number>) {
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i] - b[i]) > (i >= 12 ? 0.04 : 0.015 * Math.max(1, Math.abs(a[i])))) {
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
  /** Parents come first, so everything below a node is between it and its end. */
  const ends = nodes.map((_, i) => i + 1)
  nodes.forEach(({ parent, position: p, rotation: q, scale: s }, i) => {
    const own = mat4FromTRS({ x: p[0], y: p[1], z: p[2] }, { x: q[0], y: q[1], z: q[2], w: q[3] }, { x: s[0], y: s[1], z: s[2] })
    matrices[i] = (parent < 0 ? own : mat4Multiply(matrices[parent], own)) as typeof matrices[0]
  })
  for (let i = nodes.length - 1; i > 0; i--) {
    ends[nodes[i].parent] = Math.max(ends[nodes[i].parent], ends[i])
  }
  const byMesh = new Map<string, number[]>()
  /** How many things of each node are still to be found. */
  const open = new Int32Array(nodes.length + 1)
  items.forEach(({ mesh, node }, i) => {
    const list = byMesh.get(mesh)
    if (list) {
      list.push(i)
    } else {
      byMesh.set(mesh, [i])
    }
    if (node !== undefined) {
      open[node]++
    }
  })
  const isFound = new Uint8Array(items.length)
  const parts: PrefabPart[] = []
  /** Objects a part brings all of: what else they do comes with it. */
  const taken = new Set<bigint>()

  /** What of a prefab is there with its root in this place. */
  const match = (candidate: TemplateData, matrix: ArrayLike<number>, from = -1, to = Infinity) => {
    const own = candidate.items.filter((x) => x.lodLevel < LEVEL_STANDIN)
    const found = new Set<number>()
    for (const item of own) {
      const at = mat4Multiply(matrix as Float64Array, item.matrix as unknown as Float64Array)
      const hit = byMesh.get(item.mesh)?.find((i) => {
        const node = items[i].node ?? -1
        return !isFound[i] && !found.has(i) && (from < 0 || (node >= from && node < to)) && isSame(items[i].matrix, at)
      })
      if (hit !== undefined) {
        found.add(hit)
      }
    }
    return own.length && found.size >= own.length * ENOUGH ? found : null
  }
  const look = (i: number) => (items[i].materials ?? []).join()
  /** The one that covers the most. Of the same shape in several colors, the right one. */
  const best = async (candidates: string[], place: (candidate: TemplateData) => ArrayLike<number> | null, from?: number, to?: number) => {
    let most = { path: '', score: 0, found: new Set<number>(), matrix: [] as ArrayLike<number>, choosesItself: false }
    for (const each of candidates) {
      const candidate = await source.prefab(each).catch(() => null)
      const matrix = candidate && place(candidate)
      const found = matrix && match(candidate!, matrix, from, to)
      if (!found) {
        continue
      }
      const choosesItself = candidate!.items.some((x) => x.biome)
      const looks = new Set(candidate!.items.map((x) => (x.materials ?? []).join()))
      const score = found.size + [...found].filter((i) => looks.has(look(i))).length / (found.size + 1)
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
      if (items[i].node !== undefined) {
        open[items[i].node!]--
      }
    }
  }

  const walk = async (at: number) => {
    let left = 0
    for (let i = at; i < ends[at]; i++) {
      left += open[i]
    }
    if (!left) {
      return
    }
    if (at > 0) {
      const candidates = namesFrom(nodes[at].path.slice(nodes[at].path.lastIndexOf('/') + 1)).flatMap((x) => byName.get(x) ?? [])
      const found = candidates.length ? await best([...new Set(candidates)], () => matrices[at], at, ends[at]) : null
      if (found) {
        take(found)
        if (nodes[at].id !== undefined) {
          taken.add(nodes[at].id!)
        }
      }
    }
    for (let child = at + 1; child < ends[at]; child = ends[child]) {
      await walk(child)
    }
  }
  await walk(0)

  // The rest may have been renamed. Its meshes are still named after their prefabs.
  const meshNames = new Map<string, Promise<string>>()
  const meshName = (mesh: string) => {
    let pending = meshNames.get(mesh)
    if (!pending) {
      pending = source.db.resolveKey(mesh).then((x) => (x ? source.db.nameOf(x) : '')).then((x) => x.slice(x.lastIndexOf('/') + 1).replace(/\.\w+$/, '')).catch(() => '')
      meshNames.set(mesh, pending)
    }
    return pending
  }
  for (let i = 0; i < items.length; i++) {
    if (isFound[i]) {
      continue
    }
    const { mesh, matrix } = items[i]
    const candidates = namesFrom(await meshName(mesh)).flatMap((x) => byName.get(x) ?? [])
    const found = candidates.length
      ? await best([...new Set(candidates)], (candidate) => {
          const inverse = mat4Inverse((candidate.items.find((x) => x.mesh === mesh)?.matrix ?? []) as unknown as Float64Array)
          return inverse && mat4Multiply(matrix as unknown as Float64Array, inverse)
        })
      : null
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
