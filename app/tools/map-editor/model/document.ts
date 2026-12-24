import { computed, ref, shallowRef } from 'vue'
import type { FileMap, FilePath, Vec3, WorldFile } from '../format/world-file'
import { FILE_VERSION } from '../format/world-file'
import { FLOOR, type GridName, type Grids, gridsOf, HEIGHT, mapsOf, type Rect } from './grids'
import { LOGIC_MAP, type LogicFile, logicFile, type LogicItem, logicItems } from './logic'
import { fileObjectsOf, type MapObject, objectsOf } from './objects'
import { type CellChange, cellsOf, putCells, stepTiles, type TileChange, TileRecorder } from './tiles'

export interface MapPathItem extends FilePath {
  key: number
}

/** What the document keeps lists of. */
interface Kinds {
  objects: MapObject
  paths: MapPathItem
  logic: LogicItem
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

/** One finished change, the way it goes to the others who edit the same map. */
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
}

type Listener = { onItems?: (change: Change) => void; onGrid?: (name: GridName, rect: Rect) => void }

const UNDO_BYTES = 512 * 1024 * 1024
const UNDO_STEPS = 400
/** Steps of a series further apart than this are undone one by one (ms). */
const SERIES_GAP = 1500

const NOWHERE: Step = { name: '', items: [], tiles: null, series: '', time: 0 }

/** A map that is being edited, with everything that was done to it so it can be undone. */
export class MapDocument {
  readonly objects = new Map<number, MapObject>()
  readonly paths = new Map<number, MapPathItem>()
  readonly logic = new Map<number, LogicItem>()
  readonly grids: Grids
  readonly size: number
  /** Goes up with every change to a list, for what is worked out from them. */
  readonly revision = ref(0)
  readonly name = ref('')
  /** Tells maps apart that are open in several tabs. */
  id: string = crypto.randomUUID()
  private readonly rest: FileMap[]
  private readonly listeners = new Set<Listener>()
  private readonly past = shallowRef<Step[]>([])
  private readonly future = shallowRef<Step[]>([])
  private lastKey = 0
  private open: { name: string; series: string; items: Map<string, ItemChange>; tiles: TileRecorder } | null = null

  /** Which parts changed since the last time they were kept. */
  readonly unsaved = { grids: new Set<GridName>(), lists: false }
  /** The step at which the file on disk was written. */
  private readonly savedAt = shallowRef<Step | null>(null)

  readonly undoName = computed(() => this.past.value.at(-1)?.name ?? '')
  readonly redoName = computed(() => this.future.value.at(-1)?.name ?? '')
  /** Counts what others changed, and how much of that is in the file. */
  private readonly others = ref(0)
  private readonly savedOthers = ref(0)
  readonly isChanged = computed(() => (this.past.value.at(-1) ?? null) !== this.savedAt.value || this.others.value !== this.savedOthers.value)
  /** Gets everything done here, while the map is shared. */
  onOp: ((op: Op) => void) | null = null
  private readonly waiting: (() => void)[] = []
  private ranges = 0

  constructor(file: WorldFile, name: string, shared?: SharedLists) {
    const { grids, rest } = gridsOf(file.maps, file.size)
    this.grids = grids
    this.size = file.size
    this.name.value = name
    const extra = rest.find((x) => x.name === LOGIC_MAP)
    this.rest = rest.filter((x) => x !== extra)
    const keys = shared && [...shared.objects, ...shared.paths]
    let at = 0
    const keyOf = keys ? () => keys[at++] : this.nextKey
    const objects = objectsOf(file.objects, keyOf)
    for (const path of file.paths) {
      const key = keyOf()
      this.paths.set(key, { ...path, key })
    }
    if (shared) {
      for (const [i, group] of shared.groups) objects[i].group = group
      for (const i of shared.scaled) objects[i].isScaled = true
      for (const item of shared.logic) this.logic.set(item.key, item)
      this.lastKey = shared.firstKey
    } else if (extra) this.readExtra(extra.data, objects)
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

  /** What belongs to `toFile` for someone who joins. Each call gives another range of keys. */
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
      firstKey: this.ranges * KEY_RANGE,
    }
  }

  /** Everything of the map, ready to write. The grids aren't copied. */
  toFile(): WorldFile {
    const objects = [...this.objects.values()]
    const logic = logicFile(this.logic.values(), objects)
    const extra: FileMap[] = [{ name: LOGIC_MAP, data: new TextEncoder().encode(JSON.stringify(logic)) }]
    return {
      version: FILE_VERSION,
      time: Date.now(),
      size: this.size,
      maps: mapsOf(this.grids, [...this.rest, ...extra]),
      objects: fileObjectsOf(objects),
      paths: [...this.paths.values()].map(({ key: _, ...path }) => path),
    }
  }

  // ---------- Listening ----------

  listen(listener: Listener) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private tellItems(items: ItemChange[]) {
    if (!items.length) return
    this.unsaved.lists = true
    this.revision.value++
    const change: Change = { objects: [], paths: [], logic: [] }
    for (const item of items) change[item.kind].push(item)
    for (const { onItems } of this.listeners) onItems?.(change)
  }

  private tellGrid(name: GridName, rect: Rect) {
    this.unsaved.grids.add(name)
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
    if (this.open) return run()
    this.begin(name, series)
    try {
      run()
    } finally {
      this.commit()
    }
  }

  commit() {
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
    this.onOp?.({ items: items.map(({ kind, key, after }) => ({ kind, key, after })), cells: tiles ? cellsOf(this.grids, tiles) : [] })
    const past = this.past.value.slice()
    const last = past.at(-1)
    const time = performance.now()
    const all = new Map(last?.items.map((x) => [`${x.kind}|${x.key}`, x]))
    // Someone else can have changed it in between, and that isn't to be undone.
    const isUnbroken = items.every((x) => (all.get(`${x.kind}|${x.key}`)?.after ?? x.before) === x.before)
    if (open.series && last?.series === open.series && last !== this.savedAt.value && time - last.time < SERIES_GAP && !tiles && !last.tiles && isUnbroken) {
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
    const changed = this.putItems(items.filter((x) => !isHeld.has(`${x.kind}|${x.key}`)))
    putCells(this.grids, cells, held.flatMap((x) => x.cells), (name, rect) => this.tellGrid(name, rect))
    this.others.value++
    this.tellItems(changed)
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
    const cells = step.tiles ? stepTiles(this.grids, step.tiles, isUndo, (name, rect) => this.tellGrid(name, rect)) : []
    this.tellItems(items)
    if (items.length || cells.length) this.onOp?.({ items: items.map(({ kind, key, after }) => ({ kind, key, after })), cells })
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

  /** Whether anything isn't in the browser's copy yet. */
  get hasUnsaved() {
    return this.unsaved.lists || this.unsaved.grids.size > 0
  }

  markSaved() {
    this.savedAt.value = this.past.value.at(-1) ?? null
    this.savedOthers.value = this.others.value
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
