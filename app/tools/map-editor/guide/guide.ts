import { Vector3 } from 'three'
import { computed, effectScope, reactive, ref, shallowRef, watch } from 'vue'
import type { Pose } from '../../control-panel/map3d/render/navigation'
import type { Editor } from '../editor'
import type { GridName } from '../model/grids'
import type { Workspace } from '../ui/workspace'
import { type Ask, type Lesson, LESSONS, type Scene, type Since } from './lessons'
import { Tips } from './tips'

const KEY = 'map-editor-guide'
/** How often a lesson looks at what happened (ms). */
const PACE = 100
/** A step that is done stays for a moment, so people see that it is. */
const PAUSE = 750

/** What the guide needs of the 3D view. */
export interface GuideView {
  readonly pose: Pose
  readonly isFlying: boolean
  readonly isWalking: boolean
}

interface Kept {
  /** Nobody is asked twice. */
  isOffered: boolean
  /** The lesson that was left, and where. */
  lesson: string | null
  step: number
  finished: string[]
}

const nothing = (): Since => ({ turned: 0, flown: 0, walked: 0, grids: new Set(), brushed: 0, hadShift: false, hadAlt: false, added: 0, changed: 0, drawn: 0, bent: 0, undone: false, saved: false })

/** Runs the lessons: watches the map while someone follows one, and tells when a step is done. Costs nothing otherwise. */
export class Guide {
  readonly kept = reactive<Kept>({ isOffered: false, lesson: null, step: 0, finished: [] })
  readonly lesson = shallowRef<Lesson | null>(null)
  readonly step = ref(0)
  readonly ask = shallowRef<Ask>({ text: '' })
  readonly progress = ref(0)
  /** The step was done and the next one is about to come. */
  readonly isDone = ref(false)
  /** After the last step. */
  readonly isFinished = ref(false)
  readonly isOffering = ref(false)
  readonly tips: Tips

  /** The steps that make sense on this map, by their place in the lesson. */
  readonly path = shallowRef<number[]>([])
  readonly place = computed(() => Math.max(0, this.path.value.indexOf(this.step.value)))

  private readonly scope = effectScope()
  private since = nothing()
  private timer: ReturnType<typeof setInterval> | undefined
  private pause: ReturnType<typeof setTimeout> | undefined
  private stopListening = () => {}
  /** What the stroke that is being drawn changes. It counts once it is let go. */
  private readonly drawing = new Set<GridName>()
  private readonly at = new Vector3()
  private readonly ahead = new Vector3()
  private readonly was = { at: new Vector3(), ahead: new Vector3(), isSet: false }

  constructor(
    private readonly editor: Editor,
    private readonly workspace: Workspace,
    private readonly viewOf: () => GuideView | null,
    private readonly openFiles: () => void
  ) {
    try {
      Object.assign(this.kept, JSON.parse(localStorage.getItem(KEY) ?? '{}'))
    } catch {
      // Nothing was kept, then.
    }
    this.tips = new Tips(editor, viewOf, () => !!this.lesson.value || this.isOffering.value)
    this.scope.run(() => {
      watch(this.kept, () => {
        try {
          localStorage.setItem(KEY, JSON.stringify(this.kept))
        } catch {
          // Private windows may not keep anything.
        }
      })
      watch(editor.document, (document) => {
        this.listen()
        if (document && !this.kept.isOffered && !this.lesson.value) this.isOffering.value = true
      })
    })
  }

  dispose() {
    this.leave()
    this.tips.dispose()
    this.scope.stop()
  }

  private get scene(): Scene {
    const { editor, workspace, since, openFiles } = this
    return { editor, workspace, since, openFiles, isWalking: !!this.viewOf()?.isWalking, hasFiles: editor.prefabs.isKnown.value }
  }

  // ---------- Going through a lesson ----------

  start(id: string, from = 0) {
    const lesson = LESSONS.find((x) => x.id === id)
    if (!lesson) return
    this.leave()
    this.isOffering.value = false
    this.kept.isOffered = true
    this.lesson.value = lesson
    addEventListener('pointerdown', this.onPress, true)
    this.listen()
    this.timer = setInterval(this.look, PACE)
    this.go(Math.min(from, lesson.steps.length - 1))
  }

  /** On with the one that was left. */
  resume() {
    if (this.kept.lesson) this.start(this.kept.lesson, this.kept.step)
  }

  /** What was done stays known, to go on from there. */
  leave() {
    clearInterval(this.timer)
    clearTimeout(this.pause)
    this.stopListening()
    this.stopListening = () => {}
    removeEventListener('pointerdown', this.onPress, true)
    this.lesson.value = null
    this.isFinished.value = this.isDone.value = false
  }

  decline() {
    this.isOffering.value = false
    this.kept.isOffered = true
  }

  private readPath() {
    const { scene } = this
    const { steps } = this.lesson.value!
    // Steps that were gone through stay in the count, though they may not fit any more.
    const path = steps.flatMap((x, i) => (i < this.step.value && this.path.value.includes(i) ? [i] : !x.fits || x.fits(scene) || i === this.step.value ? [i] : []))
    if (path.join() !== this.path.value.join()) this.path.value = path
  }

  private go(index: number) {
    const lesson = this.lesson.value!
    const { scene } = this
    while (index < lesson.steps.length && lesson.steps[index].fits?.(scene) === false) index++
    clearTimeout(this.pause)
    this.isDone.value = false
    this.isFinished.value = index >= lesson.steps.length
    if (this.isFinished.value) {
      clearInterval(this.timer)
      Object.assign(this.kept, { lesson: null, step: 0, finished: [...new Set([...this.kept.finished, lesson.id])] })
      return
    }
    this.step.value = index
    this.kept.lesson = lesson.id
    this.kept.step = index
    this.since = nothing()
    this.drawing.clear()
    this.was.isSet = false
    this.progress.value = 0
    this.look()
  }

  next = () => this.go(this.step.value + 1)

  back = () => {
    const before = this.path.value[this.place.value - 1]
    if (before !== undefined) this.go(before)
  }

  // ---------- Noticing what was done ----------

  private readonly look = () => {
    const { lesson, step } = this
    if (!lesson.value || this.isDone.value || this.isFinished.value) return
    this.follow()
    const { scene } = this
    this.readPath()
    const now = lesson.value.steps[step.value]
    // Such as opening Rust's files on the side while the step is about something else.
    if (now.fits?.(scene) === false && !now.done(scene)) return this.next()
    const ask = now.ask(scene)
    const { value: last } = this.ask
    if (ask.text !== last.text || ask.at !== last.at || ask.help?.name !== last.help?.name) this.ask.value = ask
    this.progress.value = Math.min(1, Math.max(0, now.done(scene)))
    if (this.progress.value < 1) return
    this.isDone.value = true
    this.pause = setTimeout(this.next, PAUSE)
  }

  private follow() {
    const { since, was, at, ahead } = this
    const view = this.viewOf()
    if (!view) return
    const { position, target } = view.pose
    at.fromArray(position)
    ahead.fromArray(target).sub(at).normalize()
    if (was.isSet) {
      const far = at.distanceTo(was.at)
      since.turned += ahead.angleTo(was.ahead) || 0
      // Only steps on the ground, not the way down to it.
      const pace = Math.hypot(at.x - was.at.x, at.z - was.at.z)
      if (view.isWalking) since.walked += pace < 1.2 ? pace : 0
      else if (view.isFlying) since.flown += far
    }
    was.at.copy(at)
    was.ahead.copy(ahead)
    was.isSet = true
    if (this.editor.document.value?.isOpen) return void (since.brushed += PACE / 1000)
    for (const x of this.drawing) since.grids.add(x)
    this.drawing.clear()
  }

  private readonly onPress = (event: PointerEvent) => {
    if (!(event.target instanceof HTMLCanvasElement)) return
    this.since.hadShift = event.shiftKey
    this.since.hadAlt = event.altKey
  }

  private listen() {
    this.stopListening()
    this.stopListening = () => {}
    const document = this.editor.document.value
    if (!document || !this.lesson.value) return
    // Every change is part of an open step, only undoing and redoing isn't.
    const isBack = () => !document.isOpen
    this.stopListening = document.listen({
      onGrid: (name) => (isBack() ? (this.since.undone = true) : this.drawing.add(name)),
      onItems: ({ objects, paths, logic }) => {
        const { since } = this
        if (isBack()) return void (since.undone = true)
        for (const x of objects) {
          if (x.after && x.before) since.changed++
          else if (x.after) since.added++
        }
        for (const x of [...paths, ...logic]) {
          if (x.after && x.before) since.bent++
          else if (x.after) since.drawn++
        }
      },
    })
  }

  saved() {
    this.since.saved = true
  }
}
