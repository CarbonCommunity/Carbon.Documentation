import { computed, ref, shallowRef } from 'vue'
import type { TerrainPictures } from '../../control-panel/map3d/render/terrain-field'
import type { FilePath, Vec3, WorldFile } from '../format/world-file'
import { noteBlocks } from './cells'
import { FLOOR, GRID_NAMES, type GridName, type Grids, gridsOf, HEIGHT, type Rect } from './grids'
import type { MapKeeper } from './keeper'
import { LOGIC_MAP, type LogicFile, type LogicItem, logicItems } from './logic'
import { type MapObject, objectsOf } from './objects'
import { isRustEdit, linkThings, type RustEditData } from './rustedit-data'
import { swapTiles, type TileChange, TileRecorder } from './tiles'

export interface MapPathItem extends FilePath {
  key: number
}

/** What the document keeps lists of. */
interface Kinds {
  objects: MapObject
  paths: MapPathItem
  logic: LogicItem
  old: RustEditData
}
export type Kind = keyof Kinds

interface ItemChange {
  kind: Kind
  key: number
  before: Kinds[Kind] | null
  after: Kinds[Kind] | null
}

interface Step {
  name: string
  items: ItemChange[]
  tiles: TileChange | null
  /** Steps in a row with the same one become one, like the many moves of a slider. */
  series: string
  time: number
}

/** What changed, for whoever draws it. */
export interface Change {
  objects: ItemChange[]
  paths: ItemChange[]
  logic: ItemChange[]
  old: ItemChange[]
}

type Listener = { onItems?: (change: Change) => void; onGrid?: (name: GridName, rect: Rect) => void }

const UNDO_BYTES = 512 * 1024 * 1024
const UNDO_STEPS = 400
/** Steps of a series further apart than this are undone one by one (ms). */
const SERIES_GAP = 1500
/** For so long a slow step may hold up a frame (ms). */
const SLICE = 8

const NOWHERE: Step = { name: '', items: [], tiles: null, series: '', time: 0 }

/** A map that is being edited, with everything that was done to it so it can be undone. */
export class MapDocument {
  readonly objects = new Map<number, MapObject>()
  readonly paths = new Map<number, MapPathItem>()
  readonly logic = new Map<number, LogicItem>()
  /** What RustEdit has in the map for its own extension. */
  readonly old = new Map<number, RustEditData>()
  readonly grids: Grids
  readonly size: number
  /** Goes up with every change to a list, for what is worked out from them. */
  readonly revision = ref(0)
  readonly name = ref('')
  /** Tells maps apart that are open in several tabs. */
  id: string = crypto.randomUUID()
  private readonly listeners = new Set<Listener>()
  private readonly past = shallowRef<Step[]>([])
  private readonly future = shallowRef<Step[]>([])
  private lastKey = 0
  private open: { name: string; series: string; items: Map<string, ItemChange>; tiles: TileRecorder; rest?: Generator<void> | null } | null = null
  /** Whether the step that goes on over several frames is having its turn. */
  private isWorking = false

  /** Which parts changed since the copy beside the page got them. */
  readonly unsaved = { blocks: Object.fromEntries(GRID_NAMES.map((x) => [x, new Set<number>()])) as Record<GridName, Set<number>>, lists: false }
  /** The worker with a copy of it, and what that worked out for the picture. */
  beside: { keeper: MapKeeper; pictures: TerrainPictures | null } | null = null
  /** Whether anything was ever done to it. A file that was only opened is written as it was. */
  isTouched = false
  /** The step at which the file on disk was written. */
  private readonly savedAt = shallowRef<Step | null>(null)

  readonly undoName = computed(() => this.past.value.at(-1)?.name ?? '')
  readonly redoName = computed(() => this.future.value.at(-1)?.name ?? '')
  readonly isChanged = computed(() => (this.past.value.at(-1) ?? null) !== this.savedAt.value)

  constructor(file: WorldFile, name: string) {
    const { grids, rest } = gridsOf(file.maps, file.size)
    this.grids = grids
    this.size = file.size
    this.name.value = name
    const extra = rest.find((x) => x.name === LOGIC_MAP)
    const objects = objectsOf(file.objects, this.nextKey)
    for (const map of rest.filter(isRustEdit)) {
      const old = { ...map, key: this.nextKey() }
      linkThings(old, objects)
      this.old.set(old.key, old)
    }
    for (const path of file.paths) {
      const key = this.nextKey()
      this.paths.set(key, { ...path, key })
    }
    if (extra) this.readExtra(extra.data, objects)
    for (const object of objects) this.objects.set(object.key, object)
  }

  readonly nextKey = () => ++this.lastKey

  private readExtra(data: Uint8Array, objects: MapObject[]) {
    let file: LogicFile
    try {
      file = JSON.parse(new TextDecoder().decode(data))
    } catch {
      return
    }
    for (const group of file.groups ?? []) {
      const id = this.nextKey()
      for (const i of group) if (objects[i]) objects[i].group = id
    }
    for (const i of file.scaled ?? []) if (objects[i]) objects[i].isScaled = true
    const keys = objects.map((x) => x.key)
    for (const item of logicItems(file, keys, this.nextKey)) this.logic.set(item.key, item)
  }

  // ---------- Listening ----------

  listen(listener: Listener) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private tellItems(items: ItemChange[]) {
    if (!items.length) return
    this.unsaved.lists = this.isTouched = true
    this.revision.value++
    const change: Change = { objects: [], paths: [], logic: [], old: [] }
    for (const item of items) change[item.kind].push(item)
    for (const { onItems } of this.listeners) onItems?.(change)
  }

  private tellGrid(name: GridName, rect: Rect) {
    noteBlocks(this.unsaved.blocks[name], this.grids[name], rect)
    this.isTouched = true
    for (const { onGrid } of this.listeners) onGrid?.(name, rect)
  }

  // ---------- Editing ----------

  /** Everything changed until `commit` is undone in one go. */
  begin(name: string, series = '') {
    this.commit()
    this.open = { name, series, items: new Map(), tiles: new TileRecorder(this.grids) }
  }

  get isOpen() {
    return !!this.open
  }

  /** Runs one step from beginning to end. Inside another step it becomes part of that one. */
  edit(name: string, run: () => void, series = '') {
    if (this.open && (!this.open.rest || this.isWorking)) return run()
    this.begin(name, series)
    try {
      run()
    } finally {
      this.commit()
    }
  }

  /**
   * One step that is done a little every frame, up to each `yield`, so the map never stands still. Whatever
   * comes before it's done, like the next step or saving, gets the rest at once. What changed in the grids is
   * found and told at the end: there is no need for `touched`.
   */
  async editSlowly(name: string, work: () => Generator<void>) {
    this.begin(name)
    const open = this.open!
    open.rest = (function* (tell: (name: GridName, rect: Rect) => void) {
      yield* work()
      yield* open.tiles.finishing(tell)
    })((name, rect) => this.tellGrid(name, rect))
    try {
      while (this.open === open && !this.workOn(performance.now() + SLICE)) {
        // A page that can't be seen gets no frames.
        await new Promise((resolve) => (requestAnimationFrame(resolve), setTimeout(resolve, 100)))
      }
    } finally {
      if (this.open === open) this.commit()
    }
  }

  /** Whether that was all of it. */
  private workOn(until: number) {
    const open = this.open!
    this.isWorking = true
    try {
      let isDone = false
      do isDone = !!open.rest!.next().done
      while (!isDone && performance.now() < until)
      if (isDone) open.rest = null
      return isDone
    } catch (ex) {
      open.rest = null
      throw ex
    } finally {
      this.isWorking = false
    }
  }

  private finishRest() {
    if (this.open?.rest && !this.isWorking) this.workOn(Infinity)
  }

  commit() {
    this.finishRest()
    const { open } = this
    if (!open) return
    this.open = null
    const items = [...open.items.values()].filter((x) => x.before !== x.after)
    const tiles = open.tiles.done()
    if (!items.length && !tiles) return
    const past = this.past.value.slice()
    const last = past.at(-1)
    const time = performance.now()
    if (open.series && last?.series === open.series && last !== this.savedAt.value && time - last.time < SERIES_GAP && !tiles && !last.tiles) {
      const all = new Map(last.items.map((x) => [`${x.kind}|${x.key}`, x]))
      for (const item of items) {
        const id = `${item.kind}|${item.key}`
        all.set(id, { ...item, before: all.has(id) ? all.get(id)!.before : item.before })
      }
      past[past.length - 1] = { ...last, items: [...all.values()], time }
    } else past.push({ name: open.name, items, tiles, series: open.series, time })
    // The oldest steps go once they take up too much.
    let bytes = past.reduce((sum, x) => sum + (x.tiles?.bytes ?? 0), 0)
    while (past.length > UNDO_STEPS || (bytes > UNDO_BYTES && past.length > 1)) bytes -= past.shift()!.tiles?.bytes ?? 0
    this.past.value = past
    this.future.value = []
  }

  /** Takes back what was done since `begin`. */
  cancel() {
    if (!this.open) return
    this.commit()
    if (!this.undo()) return
    this.future.value = this.future.value.slice(0, -1)
  }

  /** Puts items in, replaces them, or takes out the keys. */
  change<K extends Kind>(kind: K, put: Kinds[K][], remove: number[] = []) {
    this.edit('Edit', () => {
      const list = this[kind] as unknown as Map<number, Kinds[K]>
      const items: ItemChange[] = []
      const note = (key: number, after: Kinds[K] | null) => {
        const before = list.get(key) ?? null
        if (after) list.set(key, after)
        else list.delete(key)
        items.push({ kind, key, before, after })
        const id = `${kind}|${key}`
        const known = this.open!.items.get(id)
        if (known) known.after = after
        else this.open!.items.set(id, { kind, key, before, after })
      }
      for (const item of put) note(item.key, item)
      for (const key of remove) if (list.has(key)) note(key, null)
      this.tellItems(items)
      if (kind === 'objects' && remove.length) this.dropLoose(new Set(remove))
    })
  }

  /** Wires and options go with the objects they belong to. */
  private dropLoose(gone: Set<number>) {
    const loose = [...this.logic.values()].filter((x) => (x.kind === 'wire' && (gone.has(x.from) || gone.has(x.to))) || (x.kind === 'options' && gone.has(x.object)))
    if (loose.length) this.change('logic', [], loose.map((x) => x.key))
  }

  /** Call before changing cells of a grid, inside a step... */
  touch(name: GridName, rect: Rect) {
    if (!this.open) throw new Error('Cells can only change inside a step.')
    this.open.tiles.touch(name, rect)
  }

  /** ...and this after. */
  touched(name: GridName, rect: Rect) {
    this.tellGrid(name, rect)
  }

  /** The value a cell had when this step began. */
  before(name: GridName, x: number, z: number, channel = 0) {
    return this.open!.tiles.before(name, x, z, channel)
  }

  // ---------- Undoing ----------

  private step(from: typeof this.past, to: typeof this.past, isUndo: boolean) {
    this.commit()
    const step = from.value.at(-1)
    if (!step) return false
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, step]
    const items = step.items.map((x) => (isUndo ? { ...x, before: x.after, after: x.before } : x))
    if (isUndo) items.reverse()
    for (const { kind, key, after } of items) {
      const list = this[kind] as unknown as Map<number, Kinds[Kind]>
      if (after) list.set(key, after)
      else list.delete(key)
    }
    if (step.tiles) swapTiles(this.grids, step.tiles, (name, rect) => this.tellGrid(name, rect))
    this.tellItems(items)
    return true
  }

  undo() {
    return this.step(this.past, this.future, true)
  }

  redo() {
    return this.step(this.future, this.past, false)
  }

  /** For what is kept in the browser and in no file. No step is ever this one, so it stays changed until it gets saved. */
  markUnsaved() {
    this.savedAt.value = NOWHERE
  }

  /** Whether the copy beside the page misses anything. */
  get hasUnsaved() {
    return this.unsaved.lists || GRID_NAMES.some((x) => this.unsaved.blocks[x].size > 0)
  }

  /** The newest step, to say later that the file has everything up to it. */
  get newest(): object | null {
    return this.past.value.at(-1) ?? null
  }

  markSaved(newest = this.newest) {
    this.savedAt.value = newest as Step | null
  }

  // ---------- Reading the ground ----------

  /** World x or z of a cell of a grid whose cells sit on the corners, like the heights. */
  coordinate(cell: number, res: number) {
    return (cell / (res - 1) - 0.5) * this.size
  }

  /** Height of the ground at a place, in metres above the sea. */
  heightAt(x: number, z: number) {
    const { res, data } = this.grids.height
    const at = (v: number) => Math.min(1, Math.max(0, v / this.size + 0.5)) * (res - 1)
    const fx = at(x)
    const fz = at(z)
    const x0 = Math.min(res - 2, Math.floor(fx))
    const z0 = Math.min(res - 2, Math.floor(fz))
    const tx = fx - x0
    const tz = fz - z0
    const i = z0 * res + x0
    const a = data[i] + (data[i + 1] - data[i]) * tx
    const b = data[i + res] + (data[i + res + 1] - data[i + res]) * tx
    return FLOOR + ((a + (b - a) * tz) / 32766) * HEIGHT
  }

  normalAt(x: number, z: number): Vec3 {
    const step = this.size / (this.grids.height.res - 1)
    const dx = (this.heightAt(x - step, z) - this.heightAt(x + step, z)) / (2 * step)
    const dz = (this.heightAt(x, z - step) - this.heightAt(x, z + step)) / (2 * step)
    const length = Math.hypot(dx, 1, dz)
    return [dx / length, 1 / length, dz / length]
  }
}
