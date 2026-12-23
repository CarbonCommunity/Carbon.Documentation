import { foldable, foldAll, foldedRanges, foldEffect, foldService, unfoldAll, unfoldEffect } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

const MAX_LINES = 20_000
const depthOf = (text: string, tab: number) => {
  let depth = 0
  for (const x of text) {
    if (x === ' ') depth++
    else if (x === '\t') depth += tab - (depth % tab)
    else return depth
  }
  return -1
}

const OPENS = /^\s*\{\s*$/

/** Folds what is further in than the line above it, and #region. For languages without a real parser. */
export const foldByIndent = foldService.of((state, from) => {
  const first = state.doc.lineAt(from)
  if (/^\s*#region\b/.test(first.text)) {
    let open = 1
    for (let i = first.number + 1; i <= state.doc.lines; i++) {
      const line = state.doc.line(i)
      if (/^\s*#region\b/.test(line.text)) open++
      if (/^\s*#endregion\b/.test(line.text) && --open === 0) return { from: first.to, to: line.to }
    }
    return null
  }
  const depth = depthOf(first.text, state.tabSize)
  if (depth < 0) return null
  // A bracket on a line of its own folds with the line it belongs to, so that one line is left of a method.
  const isHead = (number: number) => {
    if (number < 1 || number >= state.doc.lines) return false
    const { text } = state.doc.line(number)
    const next = state.doc.line(number + 1).text
    return OPENS.test(next) && !/^\s*($|[{}#]|\/\/)/.test(text) && depthOf(text, state.tabSize) === depthOf(next, state.tabSize)
  }
  if (OPENS.test(first.text) && isHead(first.number - 1)) return null
  const hasBracket = isHead(first.number)
  let last = first
  const end = Math.min(state.doc.lines, first.number + MAX_LINES)
  for (let i = first.number + (hasBracket ? 2 : 1); i <= end; i++) {
    const line = state.doc.line(i)
    const next = depthOf(line.text, state.tabSize)
    if (next < 0) continue
    if (next <= depth) {
      if (hasBracket && next === depth && /^\s*\}/.test(line.text)) last = line
      break
    }
    last = line
  }
  return last === first ? null : { from: first.to, to: last.to }
})

// ---------- Commands, the way Visual Studio has them ----------

interface Range {
  from: number
  to: number
}

const TYPE = /^\s*(\[.*\]\s*)*((public|private|protected|internal|static|sealed|abstract|partial|readonly|ref|unsafe|new|file)\s+)*(namespace|class|struct|interface|record|enum)\b/

/** The line that says what a block is. That is the one above when the bracket has a line of its own. */
function headerOf(state: EditorState, number: number) {
  let text = state.doc.line(number).text
  if (!/^\s*(\{\s*$|:|where\b)/.test(text)) return text
  while (number > 1) {
    text = state.doc.line(--number).text
    if (!text.trim() || /^\s*(:|,|where\b|\/\/)/.test(text)) continue
    // Bases or parameters over several lines.
    if (number > 1 && /[(,:]\s*$/.test(state.doc.line(number - 1).text)) continue
    break
  }
  return text
}

/** Methods, properties and the like of C#. Types stay open, and so do the values of fields. */
export function membersOf(state: EditorState) {
  const members: Range[] = []
  for (let i = 1; i <= state.doc.lines; i++) {
    const line = state.doc.line(i)
    const range = foldable(state, line.from, line.to)
    if (!range || /^\s*#/.test(line.text)) continue
    const header = headerOf(state, i)
    if (TYPE.test(header)) continue
    const isField = /^[^(=]*=(?!>)/.test(header)
    // Parameters over several lines. The body comes after them.
    const isParameters = /[(,]\s*$/.test(line.text)
    if (!isField && !isParameters) members.push(range)
    i = state.doc.lineAt(range.to).number
  }
  return members
}

export function foldMembers(view: EditorView) {
  const members = membersOf(view.state)
  if (!members.length) return foldAll(view)
  const { head } = view.state.selection.main
  const around = members.find((x) => x.from < head && head <= x.to)
  view.dispatch({ effects: members.map((x) => foldEffect.of(x)), selection: around && { anchor: around.from } })
  return true
}

/** Opens what is folded at the cursor, or folds the block it is in. */
export function toggleBlock(view: EditorView) {
  const { state } = view
  const line = state.doc.lineAt(state.selection.main.head)
  const isBelowOpen = line.number < state.doc.lines && OPENS.test(state.doc.line(line.number + 1).text)
  const start = isBelowOpen ? line.number + 1 : line.number
  const folded: Range[] = []
  foldedRanges(state).between(line.from, state.doc.line(start).to, (from, to) => void folded.push({ from, to }))
  if (folded.length) {
    view.dispatch({ effects: folded.map((x) => unfoldEffect.of(x)) })
    return true
  }
  for (let i = start; i > 0; i--) {
    const above = state.doc.line(i)
    const range = foldable(state, above.from, above.to)
    if (!range || range.to < line.from) continue
    view.dispatch({ effects: foldEffect.of(range), selection: state.selection.main.head > range.from ? { anchor: range.from } : undefined })
    return true
  }
  return true
}

export function toggleAll(view: EditorView) {
  if (foldedRanges(view.state).size) unfoldAll(view)
  else foldAll(view)
  return true
}
