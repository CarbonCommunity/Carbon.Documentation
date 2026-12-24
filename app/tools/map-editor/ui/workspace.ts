import { computed, reactive, ref, watch } from 'vue'

/** Where the editor's windows are. They all live in one layer and only their rectangles change, so nothing in them starts over when one is moved. */
export type WindowId = 'tool' | 'properties' | 'prefabs' | 'objects' | 'map' | 'graphics' | 'clothes' | 'keys' | 'check'
export type Side = 'left' | 'right' | 'bottom'

const SIDES = ['left', 'right', 'bottom'] as const

export interface WindowState {
  id: WindowId
  isOpen: boolean
  place: Side | 'float'
  /** From top to bottom among those on the same side, or from left to right below the map. */
  order: number
  /** How much of its side it takes, next to the others. */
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

export const TITLE = 25
const EDGE = 48
const KEY = 'map-editor-windows'
const VERSION = 2
/** Below this there is only room for one window, under the map. */
const NARROW = 720

const window = (id: WindowId, place: WindowState['place'], order: number, isOpen: boolean, weight = 1, height = 420): WindowState => ({ id, isOpen, place, order, weight, isCollapsed: false, x: 80 + order * 28, y: 40 + order * 28, width: 310, height, z: order })
/** Small screens start with fewer and smaller windows, so there is enough of the map. */
const defaults = ({ innerWidth: wide = 1920, innerHeight: high = 1080 }: { innerWidth?: number; innerHeight?: number } = globalThis) => {
  const start = {
    /** The bottom one is as high as this instead. */
    widths: wide < 1500 ? { left: 205, right: 268, bottom: high < 850 ? 196 : 240 } : { left: 250, right: 310, bottom: 254 },
    windows: [window('tool', 'right', 0, true, 1.2), window('properties', 'right', 1, true, 1), window('map', 'bottom', 1, wide >= 1500, 0.42), window('prefabs', 'bottom', 0, true), window('objects', 'left', 0, wide >= 1150), window('graphics', 'float', 5, false, 1, 420), window('keys', 'float', 3, false, 1, 430), window('clothes', 'left', 1, false, 1.6, 460), window('check', 'float', 4, false, 1, 470)],
  }
  // Next to what is on the left, not on top of it.
  for (const x of start.windows) if (x.place === 'float') x.x = start.widths.left + 14 + (x.order - 3) * 26
  // On top, for screens that only have room for one.
  start.windows[0].z = start.windows.length
  return start
}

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

  /** Only the map, until the windows are wanted back. They stay as they were. */
  readonly isHidden = ref(false)

  readonly isNarrow = computed(() => this.area.width < NARROW)
  private readonly sides = computed(() => {
    const on = (side: Side) => this.windows.filter((x) => this.isShown(x) && x.place === side && x.id !== this.dragged.value).sort((a, b) => a.order - b.order)
    return { left: on('left'), right: on('right'), bottom: on('bottom') }
  })
  private readonly top = computed(() => this.windows.filter((x) => this.isShown(x)).sort((a, b) => b.z - a.z)[0] ?? null)

  /** What is left for the map between the docked windows. */
  readonly center = computed<Box>(() => {
    const { width, height } = this.area
    if (this.isNarrow.value) return { x: 0, y: 0, width, height: this.top.value ? Math.round(height * 0.55) : height }
    const left = this.sides.value.left.length ? this.widths.left : 0
    const right = this.sides.value.right.length ? this.widths.right : 0
    return { x: left, y: 0, width: Math.max(80, width - left - right), height: height - this.below.value }
  })

  /** How high the windows below the map are. */
  private readonly below = computed(() => {
    const { bottom } = this.sides.value
    if (!bottom.length || this.isNarrow.value) return 0
    return bottom.every((x) => x.isCollapsed) ? TITLE : Math.min(this.widths.bottom, Math.round(this.area.height * 0.6))
  })

  /** Where a side is. The right one goes all the way down, and the bottom one starts at the left edge. */
  private areaOf(side: Side): Box {
    const { width, height } = this.area
    const right = this.sides.value.right.length ? this.widths.right : 0
    if (side === 'bottom') return { x: 0, y: height - this.below.value, width: width - right, height: this.below.value }
    return side === 'left' ? { x: 0, y: 0, width: this.widths.left, height: height - this.below.value } : { x: width - this.widths.right, y: 0, width: this.widths.right, height }
  }

  readonly boxes = computed(() => {
    const out = new Map<WindowId, Box>()
    const { width, height } = this.area
    if (this.isNarrow.value) {
      const { value: center } = this.center
      if (this.top.value) out.set(this.top.value.id, { x: 0, y: center.height, width, height: height - center.height })
      return out
    }
    const bottom = this.areaOf('bottom')
    let from = 0
    const shares = this.sides.value.bottom.reduce((sum, x) => sum + x.weight, 0)
    for (const x of this.sides.value.bottom) {
      const to = from + x.weight / shares
      const left = Math.round(from * bottom.width)
      out.set(x.id, { x: left, y: x.isCollapsed ? height - TITLE : bottom.y, width: Math.round(to * bottom.width) - left, height: x.isCollapsed ? TITLE : bottom.height })
      from = to
    }
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      const open = list.filter((x) => !x.isCollapsed)
      const total = open.reduce((sum, x) => sum + x.weight, 0)
      const { height } = this.areaOf(side)
      const room = height - (list.length - open.length) * TITLE
      let y = 0
      for (const x of list) {
        const tall = x.isCollapsed ? TITLE : Math.round((room * x.weight) / total)
        out.set(x.id, { x: side === 'left' ? 0 : width - this.widths.right, y, width: this.widths[side], height: x === list.at(-1) && !x.isCollapsed ? height - y : tall })
        y += tall
      }
    }
    for (const x of this.windows) {
      if (!this.isShown(x) || (x.place !== 'float' && x.id !== this.dragged.value)) continue
      const wide = Math.min(x.width, width)
      out.set(x.id, { x: Math.max(60 - wide, Math.min(x.x, width - 60)), y: Math.max(0, Math.min(x.y, height - TITLE)), width: wide, height: x.isCollapsed ? TITLE : Math.min(x.height, height) })
    }
    return out
  })

  /** The lines that can be dragged to share out the room differently. */
  readonly splits = computed(() => {
    if (this.isNarrow.value) return []
    const out: { key: string; box: Box; side: Side; isFlat: boolean; above: WindowId | null; below: WindowId | null }[] = []
    const { bottom } = this.sides.value
    if (bottom.length) {
      const area = this.areaOf('bottom')
      if (area.height > TITLE) out.push({ key: 'bottom', side: 'bottom', isFlat: true, above: null, below: null, box: { x: 0, y: area.y - 3, width: area.width, height: 6 } })
      for (let i = 1; i < bottom.length; i++) {
        const box = this.boxes.value.get(bottom[i].id)!
        out.push({ key: `bottom-${bottom[i].id}`, side: 'bottom', isFlat: false, above: bottom[i - 1].id, below: bottom[i].id, box: { x: box.x - 3, y: area.y, width: 6, height: area.height } })
      }
    }
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      if (!list.length) continue
      out.push({ key: side, side, isFlat: false, above: null, below: null, box: { x: side === 'left' ? this.widths.left - 3 : this.area.width - this.widths.right - 3, y: 0, width: 6, height: this.areaOf(side).height } })
      const open = list.filter((x) => !x.isCollapsed)
      for (let i = 1; i < open.length; i++) {
        const box = this.boxes.value.get(open[i].id)!
        out.push({ key: `${side}-${open[i].id}`, side, isFlat: true, above: open[i - 1].id, below: open[i].id, box: { x: box.x, y: box.y - 3, width: box.width, height: 6 } })
      }
    }
    return out
  })

  /** Where the dragged window would land. */
  readonly target = computed<Box | null>(() => {
    const { value: drop } = this.drop
    if (!drop) return null
    const list = this.sides.value[drop.side]
    if (drop.side === 'bottom') {
      const area = this.areaOf('bottom')
      if (!list.length) return { ...area, y: this.area.height - this.widths.bottom, height: this.widths.bottom }
      const near = this.boxes.value.get(list[Math.min(drop.index, list.length - 1)].id)!
      const x = drop.index < list.length ? near.x : near.x + near.width
      return { x: Math.max(0, Math.min(area.width, x) - 2), y: area.y, width: 4, height: area.height }
    }
    const { x, width, height } = this.areaOf(drop.side)
    if (!list.length) return { x, y: 0, width, height }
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

  private isShown(x: WindowState) {
    return x.isOpen && !this.isHidden.value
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
    this.isHidden.value = false
    it.isOpen = true
    it.isCollapsed = false
    this.raise(id)
  }

  toggle(id: WindowId) {
    const it = this.get(id)
    if (this.isShown(it) && (!this.isNarrow.value || this.top.value === it)) it.isOpen = false
    else this.open(id)
  }

  reset() {
    this.isHidden.value = false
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
    for (const side of SIDES) {
      const list = this.sides.value[side]
      if (side === 'bottom') {
        const area = this.areaOf('bottom')
        if (this.drop.value || at.x > area.width || at.y < this.area.height - (list.length ? Math.max(EDGE, area.height * 0.6) : EDGE)) continue
        const index = list.findIndex((w) => {
          const box = this.boxes.value.get(w.id)!
          return at.x < box.x + box.width / 2
        })
        this.drop.value = { side, index: index < 0 ? list.length : index }
        continue
      }
      // The corner belongs to what is below.
      if (side === 'left' && at.y > this.area.height - this.below.value) continue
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

  /** Out of its dock into a window of its own, or back to where it belongs. */
  toggleFloat(id: WindowId) {
    const it = this.get(id)
    if (it.place === 'float') {
      const { place, order } = defaults().windows.find((x) => x.id === id)!
      it.place = place === 'float' ? 'right' : place
      it.order = order
      return
    }
    const box = this.boxes.value.get(id)!
    Object.assign(it, { place: 'float', isCollapsed: false, x: Math.max(20, Math.min(box.x, this.area.width - 420)), y: Math.max(20, Math.min(box.y, this.area.height - 460)), width: Math.min(box.width, 420), height: Math.min(Math.max(box.height, 260), 460) })
    this.raise(id)
  }

  resizeSide(side: Side, x: number, y: number) {
    if (side === 'bottom') {
      this.widths.bottom = Math.round(Math.max(110, Math.min(this.area.height - y, this.area.height * 0.6)))
      return
    }
    const other = this.sides.value[side === 'left' ? 'right' : 'left'].length ? this.widths[side === 'left' ? 'right' : 'left'] : 0
    const wanted = side === 'left' ? x : this.area.width - x
    this.widths[side] = Math.round(Math.max(200, Math.min(wanted, 560, this.area.width - other - 240)))
  }

  /** Moves the line between two windows on the same side. */
  split(above: WindowId, below: WindowId, x: number, y: number) {
    const a = this.boxes.value.get(above)!
    const b = this.boxes.value.get(below)!
    const [first, second] = [this.get(above), this.get(below)]
    const isBeside = first.place === 'bottom'
    const room = isBeside ? a.width + b.width : a.height + b.height
    const least = isBeside ? 180 : 70
    const part = Math.max(least, Math.min(room - least, isBeside ? x - a.x : y - a.y)) / room
    const weight = first.weight + second.weight
    first.weight = weight * part
    second.weight = weight * (1 - part)
  }
}
