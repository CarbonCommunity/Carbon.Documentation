import { computed, reactive, ref, watch } from 'vue'

/** Where the editor's panels are. The map fills everything, they lie on top along its edges, unless it is fitted between them. Only their rectangles change, so nothing in them starts over when one is moved. */
export type WindowId = 'tool' | 'prefabs' | 'objects' | 'map' | 'graphics' | 'clothes' | 'keys' | 'check' | 'reports' | 'share' | 'test' | 'places' | 'models'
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

/** The title of a panel. */
export const TITLE = 32
/** The groups along the top, the tools at the left and the line at the bottom, each with the line around it. */
const TOP = 37
const FOOT = 27
const STRIP = 55
const SMALL_STRIP = 53
/** Phones have the tools along the bottom. */
const LOW_STRIP = 47
const EDGE = 48
/** Higher than any screen: a window that is only as tall as what is in it. */
const TALLEST = 4000
const VERSION = 3
/** Below this there is only room for one panel, at the bottom. */
const NARROW = 720
/** Up to this width everything is a little smaller. The style sheet has it too. */
const SMALL = 1500
/** As tall as what is in them. The others take all the room there is. */
const FITTING: ReadonlySet<WindowId> = new Set(['tool', 'map', 'graphics', 'check', 'reports', 'share', 'test', 'models'])
/** What opens where the hierarchy is, one at a time. */
const TAKING_TURNS: ReadonlySet<WindowId> = new Set(['objects', 'places', 'map', 'graphics', 'clothes', 'keys', 'check', 'reports', 'share', 'test'])

const panel = (id: WindowId, place: WindowState['place'], order: number, isOpen = false): WindowState => ({ id, isOpen, place, order, weight: 1, isCollapsed: false, x: 80 + order * 28, y: 60 + order * 28, width: 300, height: 460, z: order })
/** Wide enough for all settings next to each other, in the middle. */
function settings(wide: number): WindowState {
  const width = Math.max(300, Math.min(860, wide - 160))
  return { ...panel('graphics', 'float', 2), x: Math.round((wide - width) / 2), y: TOP + 28, width, height: TALLEST }
}

/** Which panels there are, and where they start. */
export interface Layout {
  /** What it is kept under. */
  key: string
  /** Comes back when what took its place closes. */
  main: WindowId
  windows: (wide: number) => WindowState[]
}

export const EDITOR: Layout = {
  key: 'map-editor-windows',
  main: 'objects',
  windows: (wide) => [panel('tool', 'right', 0, true), panel('prefabs', 'bottom', 0), panel('objects', 'left', 0), panel('map', 'left', 1), settings(wide), panel('clothes', 'left', 3), panel('keys', 'left', 4), panel('check', 'left', 5), panel('share', 'left', 6), panel('reports', 'left', 7), panel('test', 'left', 8)],
}

/** The 3D map of a server, where there is nothing to change. */
export const VIEWER: Layout = {
  key: 'map-viewer-windows',
  main: 'places',
  // On phones they would cover half of the map.
  windows: (wide) => [panel('places', 'left', 0, wide >= NARROW), panel('models', 'left', 1, wide >= NARROW), settings(wide), panel('clothes', 'left', 3), panel('keys', 'left', 4)],
}

const defaults = (layout: Layout, { innerWidth: wide = 1920 }: { innerWidth?: number } = globalThis) => ({
  isFitted: false,
  /** The bottom one is as high as this instead. */
  widths: wide <= SMALL ? { left: 237, right: 283, bottom: 251 } : { left: 273, right: 301, bottom: 251 },
  windows: layout.windows(wide),
})

function load(layout: Layout) {
  const start = defaults(layout)
  try {
    const saved = JSON.parse(localStorage.getItem(layout.key) ?? 'null')
    // An older layout had other panels in other places.
    if (saved?.version !== VERSION) return start
    start.isFitted = saved.isFitted === true
    Object.assign(start.widths, saved.widths)
    for (const x of start.windows) {
      // Settings used to be at the side, in one long column.
      if (x.id === 'graphics' && saved.isFitted === undefined) continue
      Object.assign(x, saved.windows.find((y: WindowState) => y.id === x.id))
    }
  } catch {
    return defaults(layout)
  }
  return start
}

export class Workspace {
  /** All of the editor. */
  readonly area = reactive({ width: 0, height: 0 })
  private readonly state: ReturnType<typeof defaults>
  readonly windows: WindowState[]
  readonly widths: ReturnType<typeof defaults>['widths']
  /** How tall what is in the panels is, for those that go by it. */
  readonly tall = reactive(new Map<WindowId, number>())
  /** The panel in someone's hand, and where it would go. */
  readonly dragged = ref<WindowId | null>(null)
  readonly drop = ref<{ side: Side; index: number } | null>(null)

  /** The map is only drawn where no panel is, instead of going on below them. Less to draw, and stays when the panels are put back. */
  readonly isFitted = computed({ get: () => this.state.isFitted, set: (value) => (this.state.isFitted = value) })

  /** Only the map, until the panels are wanted back. They stay as they were. */
  readonly isHidden = ref(false)
  /** On foot there is nothing for the tools to do. Their panel comes back afterwards. */
  readonly isOnFoot = ref(false)
  /** The hierarchy comes back when what took its place closes. */
  private isWaiting = false

  readonly isNarrow = computed(() => this.area.width < NARROW)
  private readonly sides = computed(() => {
    const on = (side: Side) => this.windows.filter((x) => this.isShown(x) && x.place === side && x.id !== this.dragged.value).sort((a, b) => a.order - b.order)
    return { left: on('left'), right: on('right'), bottom: on('bottom') }
  })
  private readonly top = computed(() => this.windows.filter((x) => this.isShown(x)).sort((a, b) => b.z - a.z)[0] ?? null)

  /** Where panels can be: below what is along the top, beside the tools and above the line at the bottom. */
  readonly room = computed<Box>(() => {
    const { width, height } = this.area
    if (this.isHidden.value) return { x: 0, y: 0, width, height }
    if (this.isNarrow.value) return { x: 0, y: TOP, width, height: height - TOP - LOW_STRIP }
    const strip = width <= SMALL ? SMALL_STRIP : STRIP
    return { x: strip, y: TOP, width: width - strip, height: height - TOP - FOOT }
  })

  /** What nothing covers. The map goes on below the panels, but this is where people look. */
  readonly free = computed<Box>(() => {
    const { room } = this
    const { x, y, width, height } = room.value
    if (this.isNarrow.value) return { x, y, width, height: height - this.sheet.value }
    const taken = (side: 'left' | 'right') => (this.sides.value[side].some((w) => !w.isCollapsed) ? this.widths[side] : 0)
    const left = taken('left')
    return { x: x + left, y, width: Math.max(80, width - left - taken('right')), height: Math.max(80, height - this.below.value) }
  })

  /** Where the map is drawn. */
  readonly picture = computed<Box>(() => (this.isFitted.value ? this.free.value : { x: 0, y: 0, ...this.area }))

  /** Where the panels at the right begin. */
  readonly edge = computed(() => {
    const { x, width } = this.room.value
    return x + width - (this.isNarrow.value || !this.sides.value.right.length ? 0 : this.widths.right)
  })

  /** How high the one panel on a phone is. */
  private readonly sheet = computed(() => {
    const { value: it } = this.top
    if (!it) return 0
    const most = Math.round(this.room.value.height * 0.5)
    return it.isCollapsed ? TITLE : FITTING.has(it.id) ? Math.min(most, this.fit(it.id)) : most
  })

  /** How high the panels below the map are. */
  private readonly below = computed(() => {
    const { bottom } = this.sides.value
    if (!bottom.length || this.isNarrow.value) return 0
    return bottom.every((x) => x.isCollapsed) ? TITLE : Math.min(this.widths.bottom, Math.round(this.room.value.height * 0.7))
  })
  /** The line at the bottom goes from side to side below a drawer. */
  readonly hasDrawer = computed(() => this.below.value > 0)

  private fit(id: WindowId) {
    return TITLE + (this.tall.get(id) ?? 400)
  }

  /** The left side goes all the way down past a drawer when something in it takes all that room. Else the drawer goes below it. */
  private readonly isLeftWhole = computed(() => this.sides.value.left.some((x) => !x.isCollapsed && !FITTING.has(x.id)))

  /** Where a side is. The bottom one ends at the right edge. */
  private areaOf(side: Side): Box {
    const { x, y, width, height } = this.room.value
    const left = this.isLeftWhole.value ? this.widths.left : 0
    if (side === 'bottom') return { x: x + left, y: y + height - this.below.value, width: width - left, height: this.below.value }
    const high = side === 'left' && this.isLeftWhole.value ? height : height - this.below.value
    return { x: side === 'left' ? x : x + width - this.widths.right, y, width: this.widths[side], height: high }
  }

  readonly boxes = computed(() => {
    const out = new Map<WindowId, Box>()
    const { width, height } = this.area
    if (this.isNarrow.value) {
      const { value: room } = this.room
      if (this.top.value) out.set(this.top.value.id, { x: 0, y: room.y + room.height - this.sheet.value, width, height: this.sheet.value })
      return out
    }
    const bottom = this.areaOf('bottom')
    let from = 0
    const shares = this.sides.value.bottom.reduce((sum, x) => sum + x.weight, 0)
    for (const x of this.sides.value.bottom) {
      const to = from + x.weight / shares
      const left = Math.round(from * bottom.width)
      out.set(x.id, { x: bottom.x + left, y: x.isCollapsed ? bottom.y + bottom.height - TITLE : bottom.y, width: Math.round(to * bottom.width) - left, height: x.isCollapsed ? TITLE : bottom.height })
      from = to
    }
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      const area = this.areaOf(side)
      const isFixed = (x: WindowState) => x.isCollapsed || FITTING.has(x.id)
      const others = list.filter((x) => !isFixed(x))
      const share = others.reduce((sum, x) => sum + x.weight, 0)
      // Next to one that takes what it gets, a tall one leaves it some room.
      const most = others.length ? area.height * 0.6 : area.height - (list.length - 1) * TITLE
      const heights = new Map(list.filter(isFixed).map((x) => [x.id, x.isCollapsed ? TITLE : Math.min(most, this.fit(x.id))]))
      const rest = area.height - [...heights.values()].reduce((sum, x) => sum + x, 0)
      let { y } = area
      for (const x of list) {
        const tall = Math.max(TITLE, Math.min(area.y + area.height - y, heights.get(x.id) ?? Math.round((rest * x.weight) / share)))
        out.set(x.id, { x: area.x, y, width: area.width, height: tall })
        y += tall
      }
    }
    for (const x of this.windows) {
      if (!this.isShown(x) || (x.place !== 'float' && x.id !== this.dragged.value)) continue
      const wide = Math.min(x.width, width)
      const y = Math.max(TOP, Math.min(x.y, height - TITLE))
      // Those that grow with what is in them stop at the bottom of the window, and scroll. Loose ones have a line above and below.
      const tall = FITTING.has(x.id) ? Math.min(x.height, this.fit(x.id) + 1, Math.max(160, height - FOOT - y)) : x.height
      out.set(x.id, { x: Math.max(60 - wide, Math.min(x.x, width - 60)), y, width: wide, height: x.isCollapsed ? TITLE : Math.min(tall, height - TOP) })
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
      if (area.height > TITLE) out.push({ key: 'bottom', side: 'bottom', isFlat: true, above: null, below: null, box: { x: area.x, y: area.y - 3, width: area.width, height: 6 } })
      for (let i = 1; i < bottom.length; i++) {
        const box = this.boxes.value.get(bottom[i].id)!
        out.push({ key: `bottom-${bottom[i].id}`, side: 'bottom', isFlat: false, above: bottom[i - 1].id, below: bottom[i].id, box: { x: box.x - 3, y: area.y, width: 6, height: area.height } })
      }
    }
    for (const side of ['left', 'right'] as const) {
      const list = this.sides.value[side]
      if (!list.length) continue
      const area = this.areaOf(side)
      const last = this.boxes.value.get(list.at(-1)!.id)!
      out.push({ key: side, side, isFlat: false, above: null, below: null, box: { x: side === 'left' ? area.x + area.width - 3 : area.x - 3, y: area.y, width: 6, height: last.y + last.height - area.y } })
      for (let i = 1; i < list.length; i++) {
        const [above, below] = [list[i - 1], list[i]]
        // The height of the others goes by what is in them.
        if ([above, below].some((x) => x.isCollapsed || FITTING.has(x.id))) continue
        const box = this.boxes.value.get(below.id)!
        out.push({ key: `${side}-${below.id}`, side, isFlat: true, above: above.id, below: below.id, box: { x: box.x, y: box.y - 3, width: box.width, height: 6 } })
      }
    }
    return out
  })

  /** Where the dragged panel would land. */
  readonly target = computed<Box | null>(() => {
    const { value: drop } = this.drop
    if (!drop) return null
    const list = this.sides.value[drop.side]
    const area = this.areaOf(drop.side)
    if (drop.side === 'bottom') {
      if (!list.length) return { ...area, y: area.y - this.widths.bottom, height: this.widths.bottom }
      const near = this.boxes.value.get(list[Math.min(drop.index, list.length - 1)].id)!
      const x = drop.index < list.length ? near.x : near.x + near.width
      return { x: Math.max(area.x, Math.min(area.x + area.width, x) - 2), y: area.y, width: 4, height: area.height }
    }
    if (!list.length) return area
    const near = this.boxes.value.get(list[Math.min(drop.index, list.length - 1)].id)!
    const y = drop.index < list.length ? near.y : near.y + near.height
    return { x: area.x, y: Math.max(area.y, Math.min(area.y + area.height, y) - 2), width: area.width, height: 4 }
  })

  constructor(private readonly layout = EDITOR) {
    this.state = reactive(load(layout))
    this.windows = this.state.windows
    this.widths = this.state.widths
    let timer: ReturnType<typeof setTimeout> | undefined
    watch(this.state, () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        try {
          localStorage.setItem(layout.key, JSON.stringify({ version: VERSION, ...this.state }))
        } catch {
          // Private windows may not keep anything. The layout then lasts until the page closes.
        }
      }, 300)
    }, { deep: true })
  }

  private isShown(x: WindowState) {
    return x.isOpen && !this.isHidden.value && !(x.id === 'tool' && this.isOnFoot.value)
  }

  get(id: WindowId) {
    return this.windows.find((x) => x.id === id)!
  }

  /** To the front of the others. Counted anew each time, so none ever gets above the menu and the lists. */
  raise(id: WindowId) {
    const others = this.windows.filter((x) => x.id !== id).sort((a, b) => a.z - b.z)
    for (const [i, x] of [...others, this.get(id)].entries()) if (x.z !== i) x.z = i
  }

  /** Only one of those that take turns stays on a side. */
  private makeRoom(it: WindowState) {
    if (!TAKING_TURNS.has(it.id) || it.place === 'float') return
    for (const x of this.windows) {
      if (x === it || !x.isOpen || x.place !== it.place || !TAKING_TURNS.has(x.id)) continue
      x.isOpen = false
      if (x.id === this.layout.main) this.isWaiting = true
    }
    if (it.id === this.layout.main) this.isWaiting = false
  }

  open(id: WindowId) {
    const it = this.get(id)
    this.isHidden.value = false
    if (id === 'tool') this.isOnFoot.value = false
    if (!this.isNarrow.value) this.makeRoom(it)
    it.isOpen = true
    it.isCollapsed = false
    this.raise(id)
  }

  close(id: WindowId) {
    const it = this.get(id)
    it.isOpen = false
    if (!this.isWaiting || !TAKING_TURNS.has(id) || it.place !== this.get(this.layout.main).place) return
    this.isWaiting = false
    this.get(this.layout.main).isOpen = true
  }

  /** Whether people see it, and not only its title. */
  isSeen(id: WindowId) {
    const it = this.get(id)
    return this.isShown(it) && !it.isCollapsed && (!this.isNarrow.value || this.top.value === it)
  }

  toggle(id: WindowId) {
    if (this.isSeen(id)) this.close(id)
    else this.open(id)
  }

  reset() {
    this.isHidden.value = this.isWaiting = false
    const start = defaults(this.layout)
    Object.assign(this.state.widths, start.widths)
    for (const x of start.windows) Object.assign(this.get(x.id), x)
  }

  /** What is at the left goes to the right, and the other way round. */
  swap() {
    for (const x of this.windows) if (x.place === 'left' || x.place === 'right') x.place = x.place === 'left' ? 'right' : 'left'
  }

  /** Picks a panel up where it is. `x` is where the pointer has it: a wide one gets narrower around that. */
  grab(id: WindowId, x: number) {
    const it = this.get(id)
    const box = this.boxes.value.get(id)!
    const width = Math.min(box.width, 640)
    if (it.place !== 'float') Object.assign(it, { x: x - ((x - box.x) * width) / box.width, y: box.y, width, height: FITTING.has(id) ? TALLEST : it.isCollapsed ? it.height : Math.min(box.height, 560) })
    this.dragged.value = id
    this.raise(id)
  }

  /** `at` is the pointer, `x` and `y` where the panel's corner goes. */
  move(x: number, y: number, at: { x: number; y: number }) {
    const it = this.get(this.dragged.value!)
    it.x = x
    it.y = y
    this.drop.value = null
    const { value: room } = this.room
    for (const side of SIDES) {
      const list = this.sides.value[side]
      const area = this.areaOf(side)
      if (side === 'bottom') {
        if (this.drop.value || at.x < area.x || at.y < room.y + room.height - (list.length ? Math.max(EDGE, area.height * 0.6) : EDGE)) continue
        const index = list.findIndex((w) => {
          const box = this.boxes.value.get(w.id)!
          return at.x < box.x + box.width / 2
        })
        this.drop.value = { side, index: index < 0 ? list.length : index }
        continue
      }
      // The corner belongs to what is below.
      if (at.y > area.y + area.height) continue
      const depth = list.length ? this.widths[side] * 0.6 : EDGE
      if (side === 'left' ? at.x > area.x + depth : at.x < area.x + area.width - depth) continue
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
        this.makeRoom(it)
      } else it.place = 'float'
    }
    this.dragged.value = this.drop.value = null
  }

  /** From the left to the right, and from anywhere else to the left. The tools' own panel starts at the right. */
  otherSide(id: WindowId) {
    const place = this.get(id).place
    return place === 'left' || (place !== 'right' && id === 'tool') ? 'right' : 'left'
  }

  moveOver(id: WindowId) {
    const it = this.get(id)
    it.place = this.otherSide(id)
    this.makeRoom(it)
    this.raise(id)
  }

  /** Out of its place into a window of its own, or back to where it belongs. */
  toggleFloat(id: WindowId) {
    const it = this.get(id)
    if (it.place === 'float') {
      const { place, order } = defaults(this.layout).windows.find((x) => x.id === id)!
      Object.assign(it, { place: place === 'float' ? 'left' : place, order })
      this.makeRoom(it)
      return
    }
    const usual = defaults(this.layout).windows.find((x) => x.id === id)!
    if (usual.place === 'float') {
      const { place, x, y, width, height } = usual
      Object.assign(it, { place, x, y, width, height, isCollapsed: false })
      this.raise(id)
      return
    }
    const box = this.boxes.value.get(id)!
    const { free } = this
    const [width, height] = [Math.min(box.width, 640), FITTING.has(id) ? Math.min(this.fit(id), this.area.height - TOP - 80) : Math.min(Math.max(box.height, 260), 460)]
    // Off the edge it was at, so it can be seen to be loose.
    const x = Math.max(free.value.x + 20, Math.min(box.x, free.value.x + free.value.width - width - 20))
    Object.assign(it, { place: 'float', isCollapsed: false, x, y: Math.max(TOP + 20, Math.min(box.y + 20, this.area.height - height - 60)), width, height: FITTING.has(id) ? TALLEST : height })
    this.raise(id)
  }

  resizeSide(side: Side, x: number, y: number) {
    const { value: room } = this.room
    if (side === 'bottom') {
      this.widths.bottom = Math.round(Math.max(140, Math.min(room.y + room.height - y, room.height * 0.7)))
      return
    }
    const other = side === 'left' ? 'right' : 'left'
    const taken = this.sides.value[other].length ? this.widths[other] : 0
    const wanted = side === 'left' ? x - room.x : room.x + room.width - x
    this.widths[side] = Math.round(Math.max(210, Math.min(wanted, 560, room.width - taken - 240)))
  }

  /** Moves the line between two panels on the same side. */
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
