import { foldService } from '@codemirror/language'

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
  let last = first
  const end = Math.min(state.doc.lines, first.number + MAX_LINES)
  for (let i = first.number + 1; i <= end; i++) {
    const line = state.doc.line(i)
    const next = depthOf(line.text, state.tabSize)
    if (next < 0) continue
    if (next <= depth) break
    last = line
  }
  return last === first ? null : { from: first.to, to: last.to }
})
