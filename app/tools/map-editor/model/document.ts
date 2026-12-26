import { computed, ref, shallowRef } from 'vue'
import type { TerrainPictures } from '../../control-panel/map3d/render/terrain-field'
import type { FilePath, Vec3, WorldFile } from '../format/world-file'
import { giveLogic } from './carried-logic'
import { noteBlocks } from './cells'
import type { CustomPrefab } from './custom-prefabs'
import { FLOOR, GRID_NAMES, type GridName, type Grids, gridsOf, HEIGHT, type Rect } from './grids'
import type { MapKeeper } from './keeper'
import { LOGIC_MAP, type LogicFile, type LogicItem, logicItems } from './logic'
import { type MapObject, objectsOf } from './objects'
import { isRustEdit, linkThings, type OldThing, type RustEditData, sameThings } from './rustedit-data'
import { type CellChange, cellsOf, swapTiles, takeCells, type TileChange, TileRecorder } from './tiles'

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

/** One finished change, the way it goes to the others who edit the same map. What RustEdit has is only named, as everyone has it. */
export interface Op {
  items: { kind: Kind; key: number; after: Kinds[Kind] | null }[]
  cells: CellChange[]
}

/** What someone who joins needs besides the map file: there, nothing has a key. All in the order of the file. */
export interface SharedLists {
  objects: number[]
  paths: number[]
  logic: LogicItem[]
  /** Place in the list and group. */
  groups: [number, number][]
  scaled: number[]
  /** What RustEdit has in the map, also what was taken out, as that can come back. */
  old: { key: number; name: string; data: string; things?: string[]; isIn: boolean }[]
  /** Place in the list, thing and set. */
  links: [number, string, number][]
  /** Their own new keys come after this one. */
  firstKey: number
}

/** Everyone who edits a map makes keys in a range of their own. */
const KEY_RANGE = 2 ** 32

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
  /** The names of what else the file has that isn't known here. It is written back as it was. */
  readonly unknown: readonly string[]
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
  /** Counts what others changed, and how much of that is in the file. */
  private readonly others = ref(0)
  private readonly savedOthers = ref(0)
  readonly isChanged = computed(() => (this.past.value.at(-1) ?? null) !== this.savedAt.value || this.others.value !== this.savedOthers.value)
  /** Notes how the map is now, for something that got a copy of it. The answer says whether it still is like that. */
  mark() {
    const [step, others] = [this.past.value.at(-1) ?? null, this.others.value]
    return () => (this.past.value.at(-1) ?? null) === step && this.others.value === others
  }

  /** Gets everything done here, while the map is shared. */
  onOp: ((op: Op) => void) | null = null
  private readonly waiting: (() => void)[] = []
  private ranges = 0
  /** All of RustEdit's there ever was in this map, and its things by their ids. */
  private readonly knownOld = new Map<number, RustEditData>()
  private readonly knownThings = new Map<string, OldThing>()

  constructor(file: WorldFile, name: string, shared?: SharedLists) {
    const { grids, rest } = gridsOf(file.maps, file.size)
    this.grids = grids
    this.size = file.size
    this.unknown = file.unknown ?? []
    this.name.value = name
    if (shared) {
      this.takeShared(file, shared)
      return
    }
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
    for (const old of this.old.values()) this.knowOld(old)
  }

  readonly nextKey = () => ++this.lastKey

  /** Gives somebody's own monuments back what the generator doesn't know: that each is one thing, with its wires and settings. Only for a map that was just made. */
  gather(placed: { at: number; prefab: Pick<CustomPrefab, 'objects' | 'logic'> }[]) {
    const all = [...this.objects.values()]
    for (const { at, prefab: { objects, logic } } of placed) {
      const made = all.slice(at, at + objects.length)
      if (made.length !== objects.length || made.some((x, i) => x.prefab !== objects[i].prefab)) continue
      const group = made.length > 1 ? this.nextKey() : undefined
      made.forEach((x, i) => {
        x.group = group
        x.isScaled = objects[i].isScaled
      })
      for (const item of logic ? giveLogic(logic, objects, made, this.nextKey) : []) this.logic.set(item.key, item)
    }
  }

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

  private knowOld(old: RustEditData) {
    this.knownOld.set(old.key, old)
    for (const x of old.things ?? []) this.knownThings.set(x.id, x)
  }

  // ---------- Joining someone ----------

  private takeShared(file: WorldFile, { objects: keys, paths, logic, groups, scaled, old, links, firstKey }: SharedLists) {
    let at = 0
    const objects = objectsOf(file.objects, () => keys[at++])
    file.paths.forEach((path, i) => this.paths.set(paths[i], { ...path, key: paths[i] }))
    for (const [i, group] of groups) objects[i].group = group
    for (const i of scaled) objects[i].isScaled = true
    for (const item of logic) this.logic.set(item.key, item)
    for (const { key, name, data, things, isIn } of old) {
      const map: RustEditData = { key, name, data: Uint8Array.from(atob(data), (x) => x.charCodeAt(0)) }
      const known = things ? sameThings(map, things) : map
      this.knowOld(known)
      if (isIn) this.old.set(key, known)
    }
    for (const [i, id, set] of links) objects[i].old = { thing: this.knownThings.get(id)!, set }
    for (const object of objects) this.objects.set(object.key, object)
    this.lastKey = firstKey
  }

  /** What belongs to the file for someone who joins. Each call gives another range of keys. */
  sharedLists(): SharedLists {
    const objects = [...this.objects.values()]
    let last = this.lastKey
    for (const list of [this.objects, this.paths, this.logic]) for (const key of list.keys()) last = Math.max(last, key)
    this.ranges = Math.max(this.ranges, Math.floor(last / KEY_RANGE)) + 1
    return {
      objects: objects.map((x) => x.key),
      paths: [...this.paths.keys()],
      logic: [...this.logic.values()],
      groups: objects.flatMap((x, i): [number, number][] => (x.group === undefined ? [] : [[i, x.group]])),
      scaled: objects.flatMap((x, i) => (x.isScaled ? [i] : [])),
      old: [...this.knownOld.values()].map(({ key, name, data, things }) => ({ key, name, data: textOfBytes(data), things: things?.map((x) => x.id), isIn: this.old.has(key) })),
      links: objects.flatMap((x, i): [number, string, number][] => (this.isKnown(x) ? [[i, x.old!.thing.id, x.old!.set]] : [])),
      firstKey: this.ranges * KEY_RANGE,
    }
  }

  /** Pasted from another map, it can still have a link into what RustEdit has there. */
  private isKnown({ old }: MapObject) {
    return !!old && this.knownThings.get(old.thing.id) === old.thing
  }

  /** For the others: with names in place of what RustEdit has. */
  private tellOp(items: ItemChange[], tiles: TileChange | null) {
    if (!this.onOp) return
    const cells = tiles ? cellsOf(this.grids, tiles) : []
    if (!items.length && !cells.length) return
    this.onOp({
      items: items.map(({ kind, key, after }) => {
        if (kind === 'old') return { kind, key, after: after && ({ key } as RustEditData) }
        const object = kind === 'objects' ? (after as MapObject | null) : null
        if (!object?.old) return { kind, key, after }
        return { kind, key, after: { ...object, old: this.isKnown(object) ? { thing: { id: object.old.thing.id } as OldThing, set: object.old.set } : undefined } }
      }),
      cells,
    })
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
    this.finish(open)
    while (this.waiting.length) this.waiting.shift()!()
  }

  private finish(open: NonNullable<typeof this.open>) {
    const items = [...open.items.values()].filter((x) => x.before !== x.after)
    const tiles = open.tiles.done()
    if (!items.length && !tiles) return
    this.tellOp(items, tiles)
    const past = this.past.value.slice()
    const last = past.at(-1)
    const time = performance.now()
    const isSeries = open.series && last?.series === open.series && last !== this.savedAt.value && time - last.time < SERIES_GAP && !tiles && !last.tiles
    const all = new Map(isSeries ? last.items.map((x) => [`${x.kind}|${x.key}`, x]) : [])
    // Someone else can have changed it in between, and that isn't to be undone.
    if (isSeries && items.every((x) => (all.has(`${x.kind}|${x.key}`) ? all.get(`${x.kind}|${x.key}`)!.after : x.before) === x.before)) {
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

  // ---------- Others who edit the same map ----------

  /** Runs once no step is open, so nobody else changes what a stroke or a slider is working on. Keeps the order. */
  whenFree(run: () => void) {
    if (this.open || this.waiting.length) this.waiting.push(run)
    else run()
  }

  /** Puts in what someone else did, but for what is also in `held`. It isn't among the steps that can be undone here. */
  apply({ items, cells }: Op, held: Op[] = []) {
    const isHeld = new Set(held.flatMap((x) => x.items.map(({ kind, key }) => `${kind}|${key}`)))
    const changed = this.putItems(items.filter((x) => !isHeld.has(`${x.kind}|${x.key}`)).map((x) => ({ ...x, after: this.withOld(x) })))
    const steps = [...this.past.value, ...this.future.value].flatMap((x) => x.tiles ?? [])
    takeCells(this.grids, cells, held.flatMap((x) => x.cells), steps, (name, rect) => this.tellGrid(name, rect))
    this.others.value++
    this.tellItems(changed)
  }

  private withOld({ kind, key, after }: Op['items'][number]) {
    if (!after) return null
    if (kind === 'old') return this.knownOld.get(key) ?? null
    const link = kind === 'objects' ? (after as MapObject).old : undefined
    const thing = link && this.knownThings.get(link.thing.id)
    return link ? { ...after, old: thing && { thing, set: link.set } } : after
  }

  private putItems(items: Op['items']) {
    return items.map(({ kind, key, after }): ItemChange => {
      const list = this[kind] as unknown as Map<number, Kinds[Kind]>
      const before = list.get(key) ?? null
      if (after) list.set(key, after)
      else list.delete(key)
      return { kind, key, before, after }
    })
  }

  // ---------- Undoing ----------

  private step(from: typeof this.past, to: typeof this.past, isUndo: boolean) {
    this.commit()
    const step = from.value.at(-1)
    if (!step) return false
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, step]
    const wanted = step.items.map((x) => (isUndo ? { ...x, before: x.after, after: x.before } : x))
    if (isUndo) wanted.reverse()
    // What someone else changed since stays the way they left it.
    const items = this.putItems(wanted.filter(({ kind, key, before }) => (this[kind].get(key) ?? null) === before))
    if (step.tiles) swapTiles(this.grids, step.tiles, (name, rect) => this.tellGrid(name, rect))
    this.tellItems(items)
    this.tellOp(items, step.tiles)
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

  /** The newest step, and what others did, to say later that the file has everything up to it. */
  get newest(): { step: object | null; others: number } {
    return { step: this.past.value.at(-1) ?? null, others: this.others.value }
  }

  markSaved({ step, others } = this.newest) {
    this.savedAt.value = step as Step | null
    this.savedOthers.value = others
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

/** As base64, a part at a time, as a call only takes so many arguments. */
function textOfBytes(data: Uint8Array) {
  let text = ''
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(text)
}
