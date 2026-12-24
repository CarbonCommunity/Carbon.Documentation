import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Pose } from '../../control-panel/map3d/render/navigation'
import type { Editor } from '../editor'
import type { Why } from '../format/kept-maps'
import type { FileHandle } from '../format/file-handle'
import type { MapDocument } from '../model/document'
import { MapKeeper, NoRoom } from '../model/keeper'
import { loadSession, saveSession, sessionOf } from '../model/session'

/** A map is kept once nothing changed for this long, and while someone goes on and on every so often anyway (ms). */
const PAUSE = 1000
const LONGEST = 15_000
/** After it didn't work: it takes a while, so not again right away. */
const LATER = 20_000

/** Where a map came from and goes to. */
export interface Place {
  handle: FileHandle | null
  /** When its file was written the last time that the editor knows of. */
  fileTime?: number
}

/** Keeps the open map in the browser while it is worked on, so a reload or a closed tab loses nothing. */
export function useKeeping(editor: Editor, camera: () => Pose | null, onKept: (map: MapDocument) => void) {
  const { document } = editor
  let keeper: MapKeeper | null = null
  let place: Place = { handle: null }
  let why: Why = 'work'
  /** When the map changed first and last since it was kept (ms). */
  let changedFrom = 0
  let changedAt = 0
  let keeping: Promise<void> | null = null
  /** The newest changes couldn't be kept: there is no room, or the browser keeps nothing. */
  const problem = ref<'' | 'room' | 'other'>('')

  function note() {
    changedAt = performance.now()
    changedFrom ||= changedAt
  }

  async function keepNow(map: MapDocument, from: MapKeeper) {
    changedFrom = 0
    const session = sessionOf(editor, map, camera())
    const reason = why
    why = 'work'
    try {
      await from.sync(map)
      await from.keep({ map: map.id, name: map.name.value, why: reason, isChanged: map.isChanged.value, revision: map.revision.value, handle: place.handle ?? undefined, fileTime: place.fileTime })
      saveSession(session)
      problem.value = ''
      onKept(map)
    } catch (ex) {
      why = reason
      // What the worker has is right, but it isn't in the browser.
      map.unsaved.lists = true
      problem.value = ex instanceof NoRoom ? 'room' : 'other'
      changedFrom = changedAt = performance.now() + LATER
    }
  }

  /** Keeps what changed. Resolves once it is there, or didn't work. */
  async function keep() {
    await keeping
    const map = document.value
    if (!map || !keeper || !map.hasUnsaved) return
    keeping = keepNow(map, keeper)
    await keeping
    keeping = null
  }

  /** Call when another map is about to open. The one that was open is kept to the end. */
  async function leave() {
    document.value?.commit()
    await keep()
    keeper?.dispose()
    keeper = null
  }

  /** Call when a map opened. */
  function begin(next: MapKeeper, from: Place, reason: Why) {
    keeper = next
    place = from
    why = reason
    problem.value = ''
    // Else the browser may drop it when the disk is nearly full. Firefox would ask, and it isn't worth a question.
    if ('showSaveFilePicker' in window) void navigator.storage?.persist?.().catch(() => {})
  }

  /** The file has the map now, or the map has another file. */
  function placed(next: Place) {
    place = next
    why = 'saved'
    if (document.value) document.value.unsaved.lists = true
    note()
  }

  /** An earlier version is the map now. What was there before stays as a version. */
  function wentBack() {
    why = 'back'
    if (document.value) document.value.unsaved.lists = true
    note()
  }

  /** Another tab may have kept its own map since. That one is opened next then. */
  const keepSession = () => {
    const map = document.value
    if (map && loadSession()?.id === map.id) saveSession(sessionOf(editor, map, camera()))
  }

  let ticks = 0
  const timer = setInterval(() => {
    const now = performance.now()
    const map = document.value
    if (map && !keeping && !map.isOpen && map.hasUnsaved && (now - changedAt > PAUSE || (changedFrom && now - changedFrom > LONGEST))) void keep()
    if (++ticks % 10 === 0) keepSession()
  }, 500)

  function onLeave(event: BeforeUnloadEvent) {
    const map = document.value
    if (map?.isChanged.value && (map.hasUnsaved || keeping || problem.value)) event.preventDefault()
  }

  /** Whoever goes somewhere else may not come back. */
  function onHidden() {
    if (window.document.hidden && !document.value?.isOpen && !problem.value) void keep()
  }

  onMounted(() => {
    window.document.addEventListener('visibilitychange', onHidden)
    addEventListener('beforeunload', onLeave)
    addEventListener('pagehide', keepSession)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    keepSession()
    void leave()
    window.document.removeEventListener('visibilitychange', onHidden)
    removeEventListener('beforeunload', onLeave)
    removeEventListener('pagehide', keepSession)
  })

  return { problem, note, keep, leave, begin, placed, wentBack, get place() { return place }, get keeper() { return keeper } }
}
