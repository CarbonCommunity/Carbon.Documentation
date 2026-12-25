import * as THREE from 'three'
import type { GrowthRule } from '../../rust-files/spawn-rules'
import type { Placement } from '../../control-panel/map3d/render/prop-renderer'
import type { TerrainField } from '../../control-panel/map3d/render/terrain-field'
import type { MapDocument } from '../model/document'
import type { GridName, Rect } from '../model/grids'
import { randomFrom } from '../terrain/noise'
import { GrowthLayer } from './growth-layer'

/** The numbers of a place in `spawn-places.json`: where it is, and how it is turned. */
export const PLACE = 7
/** Something that comes with a place can have places of its own, like the crates of a junk pile in a monument. */
const DEPTH = 3
/** Metres above or below the ground a place may be to count as standing on it. */
const GROUND = 3

const MANNEQUINS = 'assets/content/props/mannequin/models/merged/mannequin_'
/** The game dresses people as it spawns them, so mannequins stand in for them: for those who shoot, and for the others. */
export const GUARD = /^(scientist|npc_|scarecrow|murderer)/
const TRADER = /^(\w+_shopkeeper|missionprovider_\w+|livestockvendor_\w+|apartment_(vendor|security)|\w+_conversationalist)\.prefab$/
/** What lies around to be picked up only has a model as an item. */
const PICKUP = /^(.+\/)(keycard_\w+?|blueprintpage|blueprintbook)_(?:single)?pickup\.entity\.prefab$/

export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The prefab that shows what something looks like. */
function looksOf(path: string) {
  const name = nameOf(path)
  if (GUARD.test(name)) return `${MANNEQUINS}roadsign.prefab`
  if (TRADER.test(name)) return `${MANNEQUINS}fashionpose_tshirt.prefab`
  return path.replace(PICKUP, '$1$2.worldmodel.prefab').replace('blueprint fragment/blueprintbook', 'blueprint book/blueprintbook')
}

/** One of the lists a monument has: so many of these, in some of these places. */
interface Group {
  /** Which of the prefabs, each with how likely it is. */
  of: number[]
  most: number
  at: number[]
  /** They come up anywhere this many metres around the place. */
  around?: number
  /** They fall down to what is below the place. */
  falls?: boolean
}

export interface SpawnTable {
  prefabs: string[]
  places: Record<string, Group[]>
}

type Emit = (path: string, placement: Placement) => void

/**
 * What a server puts on the map by itself: crates, barrels, guards, doors, recyclers, ore, junk piles and so on. In
 * monuments those are the game's own places, everywhere else what is likely by its rules. They aren't in the map.
 */
export class SpawnLayer {
  private table: SpawnTable | null = null
  private isShown = false
  /** What came with each object, by where it is drawn. */
  private readonly cells = new Map<string, Map<number, Placement[]>>()
  private readonly homes = new Map<number, Set<string>>()
  private readonly spread: GrowthLayer
  /** Not drawn here for now, as something else draws them. */
  private lifted: ReadonlySet<Placement> = new Set<Placement>()
  /** Goes up whenever something else came up. */
  version = 0

  constructor(
    document: MapDocument,
    private readonly field: TerrainField,
    private readonly cellOf: (x: number, z: number) => number,
    /** Everything that is placed. */
    private readonly placed: () => Iterable<{ key: number; path: string; matrix: THREE.Matrix4 }>,
    /** Something else is there now. */
    private readonly onChange: (path: string, cell: number) => void
  ) {
    this.spread = new GrowthLayer(document, field, cellOf, onChange, (path, placement, emit) => {
      const { matrix } = placement
      this.fill(path, new THREE.Matrix4().fromArray(matrix as number[]), seedOf(matrix[12], matrix[14]), emit)
    })
  }

  /** Has it read what it needs, the first time it is shown. */
  async load(rules: () => Promise<GrowthRule[]>, isCurrent: () => boolean) {
    const [table, found] = await Promise.all([import('../spawn-places.json').then((x) => x.default as SpawnTable), rules()])
    if (!isCurrent()) return
    this.table = table
    this.spread.setRules(found)
    if (this.isShown) this.placeAll()
  }

  show(isShown: boolean) {
    if (isShown === this.isShown) return
    this.isShown = isShown
    this.spread.show(isShown)
    if (isShown) this.placeAll()
    else for (const key of [...this.homes.keys()]) this.remove(key)
  }

  private placeAll() {
    if (this.table) for (const { key, path, matrix } of this.placed()) this.place(key, path, matrix)
  }

  /** Whether anything comes with a prefab. */
  has(path: string) {
    return this.isShown && !!this.table?.places[path]
  }

  /** An object was placed or moved. */
  place(key: number, path: string, matrix: THREE.Matrix4) {
    this.remove(key)
    if (!this.has(path)) return
    const home = new Set<string>()
    this.fill(path, matrix, seedOf(matrix.elements[12], matrix.elements[14]), (child, placement) => {
      const cell = this.cellOf(placement.matrix[12], placement.matrix[14])
      const id = `${cell}|${child}`
      let owners = this.cells.get(id)
      if (!owners) this.cells.set(id, (owners = new Map()))
      const list = owners.get(key)
      if (list) list.push(placement)
      else owners.set(key, [placement])
      home.add(id)
    })
    this.homes.set(key, home)
    this.spoil(home)
  }

  remove(key: number) {
    const home = this.homes.get(key)
    if (!home) return
    this.homes.delete(key)
    for (const id of home) {
      const owners = this.cells.get(id)
      owners?.delete(key)
      if (!owners?.size) this.cells.delete(id)
    }
    this.spoil(home)
  }

  private spoil(home: Set<string>) {
    this.version++
    for (const id of home) {
      const at = id.indexOf('|')
      this.onChange(id.slice(at + 1), Number(id.slice(0, at)))
    }
  }

  /** The same ones come up in the same place every time. A server draws again after every restart. */
  private fill(path: string, matrix: THREE.Matrix4, seed: number, emit: Emit, depth = 0) {
    const { table, field } = this
    const groups = table?.places[path]
    if (!table || !groups || depth === DEPTH) return
    const random = randomFrom(seed)
    const parent = new THREE.Quaternion()
    matrix.decompose(new THREE.Vector3(), parent, new THREE.Vector3())
    for (const { of, most, at, around = 0, falls } of groups) {
      const free = Array.from({ length: at.length / PLACE }, (_, i) => i)
      const isAll = most >= free.length
      for (let n = 0; n < most; n++) {
        const from = isAll ? n : Math.floor(random() * free.length)
        const i = (around ? free[from % free.length] : isAll ? free[from] : free.splice(from, 1)[0]) * PLACE
        const kind = table.prefabs[pick(of, random())]
        const position = new THREE.Vector3(at[i], at[i + 1], at[i + 2]).applyMatrix4(matrix)
        const turn = new THREE.Quaternion(at[i + 3], at[i + 4], at[i + 5], at[i + 6]).premultiply(parent)
        if (around) {
          const angle = random() * Math.PI * 2
          const far = Math.sqrt(random()) * around
          const isOnGround = Math.abs(field.heightAt(position.x, position.z) - position.y) < GROUND
          position.x += Math.cos(angle) * far
          position.z += Math.sin(angle) * far
          if (isOnGround) position.y = field.heightAt(position.x, position.z)
          turn.multiply(new THREE.Quaternion().setFromAxisAngle(UP, random() * Math.PI * 2))
        }
        // Beside the junk they stand on the ground, whatever way that leans.
        if (path.includes('/junkpile/') && (falls || GUARD.test(nameOf(kind)))) position.y = field.heightAt(position.x, position.z)
        if (GUARD.test(nameOf(kind))) turn.setFromAxisAngle(UP, random() * Math.PI * 2)
        // Buoys come up from what they mark.
        if (nameOf(kind).startsWith('oceanwreckbuoy')) position.y = 0
        // The server spawns them at their own size, whatever that of the monument.
        const own = new THREE.Matrix4().compose(position, turn, FULL)
        emit(looksOf(kind), { matrix: own.toArray(new Float32Array(16)) as Float32Array, biome: field.dominantBiome(position.x, position.z) })
        this.fill(kind, own, Math.floor(random() * 2 ** 31), emit, depth + 1)
      }
    }
  }

  at(path: string, cell: number) {
    const all = [...this.spread.at(path, cell)]
    for (const list of this.cells.get(`${cell}|${path}`)?.values() ?? []) all.push(...list.filter((x) => !this.lifted.has(x)))
    return all
  }

  /** What came with the objects of the map, of the prefabs that are asked for. */
  *some(isWanted: (path: string) => boolean): Generator<{ path: string; placement: Placement }> {
    for (const [id, owners] of this.cells) {
      const path = id.slice(id.indexOf('|') + 1)
      if (!isWanted(path)) continue
      for (const list of owners.values()) for (const placement of list) yield { path, placement }
    }
  }

  /** Takes these out of the picture, and puts back those from before. */
  lift(items: { path: string; placement: Placement }[]) {
    const before = this.lifted
    this.lifted = new Set(items.map((x) => x.placement))
    for (const { path, placement } of items) if (!before.has(placement)) this.onChange(path, this.cellAt(placement))
    for (const { path, placement } of this.liftedItems) if (!this.lifted.has(placement)) this.onChange(path, this.cellAt(placement))
    this.liftedItems = items
  }

  private liftedItems: { path: string; placement: Placement }[] = []

  private cellAt({ matrix }: Placement) {
    return this.cellOf(matrix[12], matrix[14])
  }

  /** The land changed in some cells of a grid. */
  change(name: GridName, rect: Rect) {
    this.spread.change(name, rect)
  }

  update(x: number, z: number) {
    this.spread.update(x, z)
  }
}

const UP = new THREE.Vector3(0, 1, 0)
const FULL = new THREE.Vector3(1, 1, 1)

const seedOf = (x: number, z: number) => (Math.round(x * 10) * 73856093) ^ (Math.round(z * 10) * 19349663)

/** Which one it is, from pairs of a number and how likely it is. */
export function pick(of: number[], at: number) {
  let left = 0
  for (let i = 1; i < of.length; i += 2) left += of[i]
  left *= at
  for (let i = 0; i < of.length; i += 2) if ((left -= of[i + 1]) < 0) return of[i]
  return of[0]
}
