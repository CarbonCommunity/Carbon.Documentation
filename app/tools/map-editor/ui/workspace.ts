import { computed, reactive, ref, watch } from 'vue'

/** Where the editor's windows are. They all live in one layer and only their rectangles change, so nothing in them starts over when one is moved. */
export type WindowId = 'tool' | 'properties' | 'prefabs' | 'objects' | 'map' | 'keys'
export type Side = 'left' | 'right'

export interface WindowState {
  id: WindowId
  isOpen: boolean
  place: Side | 'float'
  /** From top to bottom among those on the same side. */
  order: number
  /** How much of its side's height it takes, next to the others. */
  weight: number
  isCollapsed: boolean
  x: number
  y: number
  width: number
  height: number
  z: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export const TITLE = 26
const EDGE = 48
const KEY = 'map-editor-windows'
const VERSION = 1
/** Below this there is only room for one window, under the map. */
const NARROW = 720

const window = (id: WindowId, place: WindowState['place'], order: number, isOpen: boolean, weight = 1, height = 420): WindowState => ({ id, isOpen, place, order, weight, isCollapsed: false, x: 80 + order * 28, y: 40 + order * 28, width: 270, height, z: order })
const defaults = () => ({
  widths: { left: 264, right: 264 },
  windows: [window('tool', 'right', 0, true, 1.25), window('properties', 'right', 1, true), window('map', 'right', 2, false), window('prefabs', 'left', 0, false, 1.6), window('objects', 'left', 1, false), window('keys', 'float', 3, false, 1, 380)],
})

function load() {
  const start = defaults()
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved?.version !== VERSION) return start
    Object.assign(start.widths, saved.widths)
    for (const x of start.windows) Object.assign(x, saved.windows.find((y: WindowState) => y.id === x.id))
  } catch {
    return defaults()
  }
  return start
}

export class Workspace {
  readonly area = reactive({ width: 0, height: 0 })
  private readonly state = reactive(load())
  readonly windows = this.state.windows
  readonly widths = this.state.widths
  /** The window in someone's hand, and where it would go. */
  readonly dragged = ref<WindowId | null>(null)
  readonly drop = ref<{ side: Side; index: number } | null>(null)

  readonly isNarrow = computed(() => this.area.width < NARROW)
  private readonly sides = computed(() => {
    const on = (side: Side) => this.windows.filter((x) => x.isOpen && x.place === side && x.id !== this.dragged.value).sort((a, b) => a.order - b.order)
    return { left: on('left'), right: on('right') }
  })
  private readonly top = computed(() => this.windows.filter((x) => x.isOpen).sort((a, b) => b.z - a.z)[0] ?? null)

  /** What is left for the map between the docked windows. */
  readonly center = computed<Box>(() => {
    const { width, height } = this.area
    if (this.isNarrow.value) return { x: 0, y: 0, width, height: this.top.value ? Math.round(height * 0.55) : height }
    const left = this.sides.value.left.length ? this.widths.left : 0
    const right = this.sides.value.right.length ? this.widths.right : 0
    return { x: left, y: 0, width: Math.max(80, width - left - right), height }
  })

  readonly boxes = computed(() => {
    const out = new Map<WindowId, Box>()
    const { width, height } = this.area
    if (this.isNarrow.value) {
      const { value: center } = this.center
      if (this.top.value) out.set(this.top.value.id, { x: 0, y: center.height, width, height: height - center.height })
      return out
    }
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      const open = list.filter((x) => !x.isCollapsed)
      const total = open.reduce((sum, x) => sum + x.weight, 0)
      const room = height - (list.length - open.length) * TITLE
      let y = 0
      for (const x of list) {
        const tall = x.isCollapsed ? TITLE : Math.round((room * x.weight) / total)
        out.set(x.id, { x: side === 'left' ? 0 : width - this.widths.right, y, width: this.widths[side], height: x === list.at(-1) && !x.isCollapsed ? height - y : tall })
        y += tall
      }
    }
    for (const x of this.windows) {
      if (!x.isOpen || (x.place !== 'float' && x.id !== this.dragged.value)) continue
      const wide = Math.min(x.width, width)
      out.set(x.id, { x: Math.max(60 - wide, Math.min(x.x, width - 60)), y: Math.max(0, Math.min(x.y, height - TITLE)), width: wide, height: x.isCollapsed ? TITLE : Math.min(x.height, height) })
    }
    return out
  })

  /** The lines that can be dragged to share out the room differently. */
  readonly splits = computed(() => {
    if (this.isNarrow.value) return []
    const out: { key: string; box: Box; side: Side; above: WindowId | null; below: WindowId | null }[] = []
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      if (!list.length) continue
      out.push({ key: side, side, above: null, below: null, box: { x: side === 'left' ? this.widths.left - 3 : this.area.width - this.widths.right - 3, y: 0, width: 6, height: this.area.height } })
      const open = list.filter((x) => !x.isCollapsed)
      for (let i = 1; i < open.length; i++) {
        const box = this.boxes.value.get(open[i].id)!
        out.push({ key: `${side}-${open[i].id}`, side, above: open[i - 1].id, below: open[i].id, box: { x: box.x, y: box.y - 3, width: box.width, height: 6 } })
      }
    }
    return out
  })

  /** Where the dragged window would land. */
  readonly target = computed<Box | null>(() => {
    const { value: drop } = this.drop
    if (!drop) return null
    const list = this.sides.value[drop.side]
    const width = this.widths[drop.side]
    const x = drop.side === 'left' ? 0 : this.area.width - width
    if (!list.length) return { x, y: 0, width, height: this.area.height }
    const near = this.boxes.value.get(list[Math.min(drop.index, list.length - 1)].id)!
    const y = drop.index < list.length ? near.y : near.y + near.height
    return { x, y: Math.max(0, Math.min(this.area.height, y) - 2), width, height: 4 }
  })

  constructor() {
    let timer: ReturnType<typeof setTimeout> | undefined
    watch(this.state, () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        try {
          localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...this.state }))
        } catch {
          // Private windows may not keep anything. The layout then lasts until the page closes.
        }
      }, 300)
    }, { deep: true })
  }

  get(id: WindowId) {
    return this.windows.find((x) => x.id === id)!
  }

  raise(id: WindowId) {
    const top = Math.max(...this.windows.map((x) => x.z))
    const it = this.get(id)
    if (it.z < top || this.windows.some((x) => x !== it && x.z === top)) it.z = top + 1
  }

  open(id: WindowId) {
    const it = this.get(id)
    it.isOpen = true
    it.isCollapsed = false
    this.raise(id)
  }

  toggle(id: WindowId) {
    const it = this.get(id)
    if (it.isOpen && (!this.isNarrow.value || this.top.value === it)) it.isOpen = false
    else this.open(id)
  }

  reset() {
    const start = defaults()
    Object.assign(this.state.widths, start.widths)
    for (const x of start.windows) Object.assign(this.get(x.id), x)
  }

  /** Picks a window up where it is. */
  grab(id: WindowId) {
    const it = this.get(id)
    const box = this.boxes.value.get(id)!
    if (it.place !== 'float') Object.assign(it, { x: box.x, y: box.y, width: box.width, height: it.isCollapsed ? it.height : Math.min(box.height, 460) })
    this.dragged.value = id
    this.raise(id)
  }

  /** `at` is the pointer, `x` and `y` where the window's corner goes. */
  move(x: number, y: number, at: { x: number; y: number }) {
    const it = this.get(this.dragged.value!)
    it.x = x
    it.y = y
    this.drop.value = null
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      const depth = list.length ? this.widths[side] * 0.6 : EDGE
      if (side === 'left' ? at.x > depth : at.x < this.area.width - depth) continue
      const index = list.findIndex((w) => {
        const box = this.boxes.value.get(w.id)!
        return at.y < box.y + box.height / 2
      })
      this.drop.value = { side, index: index < 0 ? list.length : index }
    }
  }

  release(isCancelled = false) {
    const { value: id } = this.dragged
    if (!id) return
    const it = this.get(id)
    const { value: drop } = this.drop
    if (!isCancelled) {
      if (drop) {
        const list = [...this.sides.value[drop.side]]
        list.splice(drop.index, 0, it)
        list.forEach((x, i) => (x.order = i))
        it.place = drop.side
      } else it.place = 'float'
    }
    this.dragged.value = this.drop.value = null
  }

  resizeSide(side: Side, x: number) {
    const other = this.sides.value[side === 'left' ? 'right' : 'left'].length ? this.widths[side === 'left' ? 'right' : 'left'] : 0
    const wanted = side === 'left' ? x : this.area.width - x
    this.widths[side] = Math.round(Math.max(200, Math.min(wanted, 560, this.area.width - other - 240)))
  }

  /** Moves the line between two windows on the same side. */
  split(above: WindowId, below: WindowId, y: number) {
    const a = this.boxes.value.get(above)!
    const b = this.boxes.value.get(below)!
    const [first, second] = [this.get(above), this.get(below)]
    const room = a.height + b.height
    const part = Math.max(70, Math.min(room - 70, y - a.y)) / room
    const weight = first.weight + second.weight
    first.weight = weight * part
    second.weight = weight * (1 - part)
  }
}
