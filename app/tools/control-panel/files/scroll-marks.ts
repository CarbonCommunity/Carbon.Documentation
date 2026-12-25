import { forEachDiagnostic, setDiagnosticsEffect } from '@codemirror/lint'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { trackOf } from './scroll-track'

/** Where the errors and warnings are, on the scrollbar of the editor. Pressing one goes there. */

const HEIGHT = 3

interface Mark {
  y: number
  from: number
  isError: boolean
  text: string
}

const theme = EditorView.baseTheme({
  '.cm-scroll-marks': { position: 'absolute', right: '0', zIndex: '5', pointerEvents: 'none' },
  '.cm-scroll-mark': { position: 'absolute', insetInline: '2px', height: `${HEIGHT}px`, padding: '0', border: '0', backgroundColor: 'var(--warn)', cursor: 'pointer', pointerEvents: 'auto' },
  '.cm-scroll-mark.is-error': { zIndex: '1', backgroundColor: 'var(--bad)' },
})

const plugin = ViewPlugin.fromClass(
  class {
    private readonly strip = document.createElement('div')

    constructor(private readonly view: EditorView) {
      this.strip.className = 'cm-scroll-marks'
      // The gutter and F8 have them for screen readers and the keyboard.
      this.strip.ariaHidden = 'true'
      view.dom.append(this.strip)
      this.plan()
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.geometryChanged || update.transactions.some((x) => x.effects.some((effect) => effect.is(setDiagnosticsEffect)))) this.plan()
    }

    private plan() {
      this.view.requestMeasure({ key: this, read: () => this.measure(), write: (found) => this.draw(found) })
    }

    private measure() {
      const { state, scrollDOM } = this.view
      const track = trackOf(scrollDOM)
      if (!track) return null
      const marks = new Map<number, Mark>()
      // What is above the text moves with it.
      const above = this.view.documentTop - scrollDOM.getBoundingClientRect().top + scrollDOM.scrollTop
      forEachDiagnostic(state, ({ severity, message }, from) => {
        const isError = severity === 'error'
        if (!isError && severity !== 'warning') return
        const block = this.view.lineBlockAt(from)
        const y = Math.round(track.at(above + block.top + block.height / 2) - HEIGHT / 2)
        const known = marks.get(y)
        if (!known || (isError && !known.isError)) marks.set(y, { y, from, isError, text: `Line ${state.doc.lineAt(from).number}: ${message}` })
      })
      return { track, marks: [...marks.values()] }
    }

    private draw(found: ReturnType<typeof this.measure>) {
      this.strip.replaceChildren()
      if (!found) return
      Object.assign(this.strip.style, { top: `${found.track.top}px`, width: `${found.track.width}px`, height: `${found.track.height}px` })
      for (const { y, from, isError, text } of found.marks) {
        const mark = document.createElement('button')
        mark.type = 'button'
        mark.tabIndex = -1
        mark.className = isError ? 'cm-scroll-mark is-error' : 'cm-scroll-mark'
        mark.style.top = `${y}px`
        mark.title = text
        mark.onmousedown = (event) => event.preventDefault()
        mark.onclick = () => {
          // The text can be shorter by now.
          const at = Math.min(from, this.view.state.doc.length)
          this.view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) })
          this.view.focus()
        }
        this.strip.append(mark)
      }
    }

    destroy() {
      this.strip.remove()
    }
  }
)

export const scrollMarks = [theme, plugin]
