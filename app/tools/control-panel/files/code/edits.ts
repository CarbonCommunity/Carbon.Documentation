import { indentUnit } from '@codemirror/language'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

/** Writes whole lines at the depth of the place they go to. Tabs are one step deeper. The cursor ends up behind the line `cursorLine`. */
export function insertLines(view: EditorView, from: number, to: number, lines: string[], cursorLine: number) {
  const { state } = view
  const space = /^\s*/.exec(state.doc.lineAt(from).text)![0]
  const written = lines.map((x, i) => (i ? space : '') + x.replace(/^\t+/, (tabs) => state.facet(indentUnit).repeat(tabs.length)))
  const anchor = from + written.slice(0, cursorLine + 1).join('\n').length
  view.dispatch({ changes: { from, to, insert: written.join('\n') }, selection: { anchor }, scrollIntoView: true, userEvent: 'input.complete' })
}

/** Below the usings that are there, or else below the comments at the top, because Carbon reads those. */
export function usingChange(state: EditorState, namespace: string): TransactionSpec {
  const lines = state.doc.iterLines()
  let from = 0
  let after = 0
  for (const line of lines) {
    if (/^\s*(\[|namespace\b|(public|internal|sealed|abstract|static|partial)\s|class\b)/.test(line)) break
    from += line.length + 1
    if (/^\s*using\s[^(]+;/.test(line) || (after === 0 && /^\s*\/\//.test(line))) after = Math.min(from, state.doc.length)
  }
  return { changes: { from: after, insert: `using ${namespace};\n` }, userEvent: 'input' }
}

/** Carbon reads these at the start of a line. They go to the top, below the ones that are there. */
export function requireChange(state: EditorState, plugin: string): TransactionSpec {
  let after = 0
  let from = 0
  for (const line of state.doc.iterLines()) {
    if (line.trim() && !line.startsWith('//')) break
    from += line.length + 1
    if (/^\/\/ ?(Requires|Reference):/.test(line)) after = Math.min(from, state.doc.length)
  }
  return { changes: { from: after, insert: `// Requires: ${plugin}\n` }, userEvent: 'input' }
}

const RESERVED = new Set(
  'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while'.split(' ')
)
export const isName = (text: string) => /^@?[\p{L}_][\p{L}\p{N}_]*$/u.test(text) && !RESERVED.has(text)
