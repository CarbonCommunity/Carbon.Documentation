import { foldable, foldAll, foldedRanges, language, unfoldAll } from '@codemirror/language'
import { forEachDiagnostic, type Action } from '@codemirror/lint'
import { toggleComment } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import type { EditorView } from '@codemirror/view'
import { BookOpen, ChevronsDownUp, ChevronsUpDown, ClipboardPaste, Copy, Eraser, FoldVertical, Lightbulb, ListCollapse, ListTree, MessageSquareCode, PencilLine, Scissors, Search, UnfoldVertical } from '@lucide/vue'
import type { MenuItem } from '../FileMenu.vue'
import { foldMembers, membersOf, toggleBlock } from '../folding'
import { toast } from '../../toasts'
import type { CodeActions } from './help'

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)
const ctrl = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`)
const folding = (key: string) => (isMac ? `⌃M ${key}` : `Ctrl+M, ${key}`)

/** The editor cuts and copies the whole line without a selection, which it does by itself for these. */
const clipboard = (view: EditorView, command: 'cut' | 'copy') => {
  view.focus()
  document.execCommand(command)
}
async function paste(view: EditorView) {
  view.focus()
  try {
    const text = await navigator.clipboard.readText()
    view.dispatch(view.state.replaceSelection(view.state.toText(text)), { scrollIntoView: true, userEvent: 'input.paste' })
  } catch {
    toast('bad', `Your browser doesn’t let the menu paste. ${ctrl('V')} works.`)
  }
}

/** The solutions for what is wrong at the cursor. */
function fixesAt(view: EditorView) {
  const { head } = view.state.selection.main
  const fixes: { action: Action; from: number; to: number }[] = []
  forEachDiagnostic(view.state, (x, from, to) => {
    if (from <= head && head <= to) for (const action of x.actions ?? []) if (!fixes.some((y) => y.action.name === action.name)) fixes.push({ action, from, to })
  })
  return fixes.slice(0, 4)
}

/** What a right-click in the text offers. `code` is there when the server helps with it. */
export function menuOf(view: EditorView, code: CodeActions | null): MenuItem[] {
  const { state } = view
  const line = state.doc.lineAt(state.selection.main.head)
  const canEdit = !state.readOnly
  const hasComments = state.languageDataAt('commentTokens', state.selection.main.head).length > 0
  let isFolded = false
  foldedRanges(state).between(line.from, line.to, () => {
    isFolded = true
  })
  let hasFolds = false
  for (let i = 1; !hasFolds && i <= Math.min(state.doc.lines, 400); i++) {
    const { from, to } = state.doc.line(i)
    hasFolds = !!foldable(state, from, to)
  }
  const hasMembers = state.facet(language)?.name === 'csharp' && membersOf(state).length > 0
  const run = (command: (view: EditorView) => boolean) => () => {
    view.focus()
    command(view)
  }

  const items: (MenuItem | false)[] = [
    ...(code ? fixesAt(view) : []).map(({ action, from, to }): MenuItem => ({ label: action.name, icon: Lightbulb, isDisabled: !canEdit, run: () => (action.apply(view, from, to), view.focus()) })),
    !!code && { label: 'Go to definition', icon: BookOpen, keys: 'F12', run: () => code.goToDefinition(view) },
    !!code && { label: 'Find where it’s used', icon: ListTree, keys: 'Shift+F12', run: () => code.findUses(view) },
    !!code && { label: 'Rename', icon: PencilLine, keys: 'F2', isDisabled: !canEdit, run: () => code.rename(view) },
    !!code && { label: 'Remove usings it doesn’t need', icon: Eraser, isDisabled: !canEdit, run: () => code.removeUsings(view) },
    { label: 'Cut', icon: Scissors, keys: ctrl('X'), isApart: !!code, isDisabled: !canEdit, run: () => clipboard(view, 'cut') },
    { label: 'Copy', icon: Copy, keys: ctrl('C'), run: () => clipboard(view, 'copy') },
    { label: 'Paste', icon: ClipboardPaste, keys: ctrl('V'), isDisabled: !canEdit, run: () => void paste(view) },
    { label: 'Find and replace', icon: Search, keys: ctrl('F'), isApart: true, run: run(openSearchPanel) },
    hasComments && { label: 'Comment in or out', icon: MessageSquareCode, keys: ctrl('/'), isDisabled: !canEdit, run: run(toggleComment) },
    hasFolds && { label: isFolded ? 'Unfold' : 'Fold', icon: isFolded ? ChevronsUpDown : ChevronsDownUp, keys: folding('M'), isApart: true, run: run(toggleBlock) },
    hasMembers && { label: 'Fold methods', icon: ListCollapse, keys: folding('O'), run: run(foldMembers) },
    hasFolds && { label: 'Fold everything', icon: FoldVertical, run: run(foldAll) },
    hasFolds && { label: 'Unfold everything', icon: UnfoldVertical, keys: folding('P'), run: run(unfoldAll) },
  ]
  return items.filter((x) => x !== false)
}
