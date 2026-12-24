import { effectScope, reactive, ref, shallowRef, watch } from 'vue'
import type { Editor, ToolId } from '../editor'
import type { MapObject } from '../model/objects'
import type { GuideView } from './guide'

const KEY = 'map-editor-tips'
/** Time between two tips, how long one stays, and how often the slow ones are thought about (ms). */
const GAP = 50_000
const STAY = 11_000
const PACE = 2500

export interface Tip {
  id: string
  text: string
  keys?: string
  /** The lesson that shows it. */
  lesson?: string
  run?: { name: string; act: () => void }
}

/** How often a tip may come, over all visits. Everything else comes twice. */
const ONCE = /^(tool-|search|walk)/

const TOOLS: Record<ToolId, string> = {
  select: 'Click things to move, turn and scale them.',
  place: 'A click on the map places what is picked in Prefabs. Dragging it from there works too.',
  sculpt: 'Draw over the land to raise it. Ctrl does the opposite, Shift smooths.',
  paint: 'Ground is what you see. Biome and topology tell the game what grows and spawns.',
  paths: 'Roads, rivers and tracks are lines of points. The land fits itself to them.',
  logic: 'What only Carbon servers do: ship routes, more Bradleys, wires, loot and shops.',
  measure: 'Click two places to see how far apart and how much higher they are. More clicks go on from there.',
}

/** Small advice that comes when it helps, once or twice, and never while someone is in the middle of something. */
export class Tips {
  readonly now = shallowRef<Tip | null>(null)
  readonly kept = reactive<{ isOn: boolean; seen: Record<string, number> }>({ isOn: true, seen: {} })
  private readonly scope = effectScope()
  private readonly timer: ReturnType<typeof setInterval>
  private leaving: ReturnType<typeof setTimeout> | undefined
  private last = -GAP
  private stopListening = () => {}

  private wheels = 0
  private wheelFrom = 0
  private placed = { prefab: 0, count: 0 }
  private menus = 0
  private slow = 0
  private changedSince = 0
  private worked = 0
  private readonly isPressed = ref(false)

  constructor(
    private readonly editor: Editor,
    private readonly viewOf: () => GuideView | null,
    /** Whether something else is being explained. */
    private readonly isBusy: () => boolean
  ) {
    try {
      Object.assign(this.kept, JSON.parse(localStorage.getItem(KEY) ?? '{}'))
    } catch {
      // Nothing was kept, then.
    }
    this.scope.run(() => {
      watch(this.kept, () => {
        try {
          localStorage.setItem(KEY, JSON.stringify(this.kept))
        } catch {
          // Private windows may not keep anything.
        }
      })
      watch(editor.tool, (tool) => {
        this.hide()
        if (editor.document.value && !this.viewOf()?.isWalking) this.show({ id: `tool-${tool}`, text: TOOLS[tool], lesson: LESSON_OF[tool] }, true)
      })
      watch(editor.document, (document) => {
        this.stopListening()
        this.changedSince = 0
        this.stopListening = document?.listen({ onItems: ({ objects }) => objects.length === 1 && this.onPlaced(objects[0].before as MapObject | null, objects[0].after as MapObject | null) }) ?? (() => {})
      })
    })
    addEventListener('wheel', this.onWheel, { capture: true, passive: true })
    addEventListener('pointerdown', this.onPress, true)
    addEventListener('pointerup', this.onRelease, true)
    this.timer = setInterval(this.think, PACE)
  }

  dispose() {
    clearInterval(this.timer)
    clearTimeout(this.leaving)
    this.stopListening()
    removeEventListener('wheel', this.onWheel, true)
    removeEventListener('pointerdown', this.onPress, true)
    removeEventListener('pointerup', this.onRelease, true)
    this.scope.stop()
  }

  /** Anyone may ask for a tip. Whether it comes depends on what was shown before. */
  show(tip: Tip, isNow = false) {
    const { kept } = this
    const count = kept.seen[tip.id] ?? 0
    if (!kept.isOn || this.isBusy() || count >= (ONCE.test(tip.id) ? 1 : 2)) return
    if (!isNow && (this.now.value || performance.now() - this.last < GAP)) return
    kept.seen[tip.id] = count + 1
    this.now.value = tip
    this.last = performance.now()
    this.stay()
  }

  hide() {
    clearTimeout(this.leaving)
    this.now.value = null
  }

  /** Goes by itself after a while, but not from under the pointer. */
  stay(isHeld = false) {
    clearTimeout(this.leaving)
    if (!isHeld) this.leaving = setTimeout(() => this.hide(), STAY)
  }

  turnOff() {
    this.kept.isOn = false
    this.hide()
  }

  /** From the start again, for whoever wants to see them once more. */
  toggle() {
    this.kept.isOn = !this.kept.isOn
    if (this.kept.isOn) this.kept.seen = {}
    else this.hide()
  }

  menuOpened() {
    if (++this.menus > 7) this.show({ id: 'search', text: 'finds every command, tool and prefab by a few letters.', keys: 'Ctrl K' })
  }

  // ---------- What it goes by ----------

  private readonly onWheel = (event: WheelEvent) => {
    if (!(event.target instanceof HTMLCanvasElement) || this.viewOf()?.isFlying) return
    const now = performance.now()
    if (now - this.wheelFrom > 14_000) {
      this.wheelFrom = now
      this.wheels = 0
    }
    if (++this.wheels < 34) return
    this.wheels = 0
    if (this.editor.selection.value.size) this.show({ id: 'focus', text: 'takes you right to what is selected.', keys: 'F' })
    else this.show({ id: 'fly', text: 'and W A S D fly over the map. The wheel then sets how fast.', keys: 'Right button' })
  }

  private onPlaced(before: MapObject | null, after: MapObject | null) {
    const { tool, place, document } = this.editor
    if (before || !after || tool.value !== 'place' || place.isScatter || !document.value?.isOpen) return
    this.placed = { prefab: after.prefab, count: this.placed.prefab === after.prefab ? this.placed.count + 1 : 1 }
    if (this.placed.count >= 5) this.show({ id: 'scatter', text: 'Scatter draws many of these at once, turned at random.', run: { name: 'Turn it on', act: () => (place.isScatter = true) } })
  }

  private readonly onPress = () => (this.isPressed.value = true)
  private readonly onRelease = () => (this.isPressed.value = false)

  private readonly think = () => {
    const { editor } = this
    const view = this.viewOf()
    const document = editor.document.value
    if (!view || !document || view.isWalking || view.isFlying || this.isPressed.value || window.document.hidden || !window.document.hasFocus()) return
    const tool = editor.tool.value
    if (tool === 'sculpt' || tool === 'paint' || (tool === 'place' && editor.place.isScatter)) {
      const { position: [x, y, z], target } = view.pose
      const far = Math.hypot(x - target[0], y - target[1], z - target[2])
      const { radius } = editor.brush
      if (radius > far * 1.1) this.show({ id: 'brush-large', text: 'makes the brush smaller. It is larger than what you see.', keys: '[' })
      else if (radius < far * 0.006) this.show({ id: 'brush-small', text: 'makes the brush larger. It is tiny from up here.', keys: ']' })
    }
    const fps = editor.stats.value?.fps ?? 60
    this.slow = fps && fps < 24 ? this.slow + 1 : 0
    if (this.slow > 4) this.show({ id: 'slow', text: 'The map runs slowly here. A lower quality helps.', run: { name: 'Open settings', act: () => this.onSettings() } })
    this.changedSince = document.isChanged.value ? this.changedSince + PACE : 0
    if (this.changedSince > 15 * 60_000) {
      this.changedSince = 0
      this.show({ id: 'save', text: 'writes the map file. Until then your map is only in this browser.', keys: 'Ctrl S' })
    }
    this.worked += PACE
    if (this.worked > 8 * 60_000 && document.objects.size) this.show({ id: 'walk', text: 'lets you walk around on your map like a player.', keys: 'G' })
  }

  /** Set by the editor. */
  onSettings: () => void = () => {}
}

const LESSON_OF: Record<ToolId, string> = { select: 'select', place: 'place', sculpt: 'shape', paint: 'paint', paths: 'roads', logic: 'logic', measure: '' }
