import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { EditorSelection, Prec, StateEffect, StateField, type Extension, type Text } from '@codemirror/state'
import { EditorView, hoverTooltip, keymap, showTooltip, ViewPlugin, type Tooltip, type ViewUpdate } from '@codemirror/view'
import { highlightCode } from '@lezer/highlight'
import type { CodeDefinition, CodeHelp, CodeKind, CodeProblem, CodeSignatures, CodeSuggestion, CodeUses } from '../../../server/code'
import { ask } from '../../ask'
import { plural } from '../../format'
import { messageOf, toast } from '../../toasts'
import { csharpParser, WORDS } from '../csharp'
import { palette } from '../editor'
import { insertLines, isName, requireChange, usingChange } from './edits'
import { canStartMethod, hookSuggestions } from './hooks'

/** What the server knows about C#, in the editor. */

export interface Shown {
  /** The other plugins on the server, by the name of their file. */
  plugins: () => string[]
  /** Code from the game or Carbon, made from its assembly. */
  code: (definition: Extract<CodeDefinition, { kind: 'assembly' }>) => void
  uses: (uses: CodeUses) => void
  /** Another file of the same plugin. Counts from 0. */
  file: (path: string, line: number, column: number) => void
  problems: (count: { errors: number; warnings: number }) => void
}

const el = (tag: string, name: string, ...children: (Node | string)[]) => {
  const element = document.createElement(tag)
  if (name) element.className = name
  element.append(...children)
  return element
}

/** Code in the colors of the editor. */
export function colored(code: string) {
  const box = document.createDocumentFragment()
  highlightCode(
    code,
    csharpParser.parse(code),
    palette,
    (text, classes) => box.append(classes ? el('span', classes, text) : text),
    () => box.append('\n')
  )
  return box
}

// ---------- Suggestions ----------

const ICONS: Record<CodeKind, string> = {
  other: 'text',
  namespace: 'namespace',
  class: 'class',
  struct: 'type',
  interface: 'interface',
  enum: 'enum',
  delegate: 'type',
  'enum member': 'constant',
  constant: 'constant',
  field: 'variable',
  property: 'property',
  event: 'property',
  method: 'method',
  local: 'variable',
  parameter: 'variable',
  'type parameter': 'type',
}

interface CodeCompletion extends Completion {
  returns?: string
  isObsolete?: boolean
}

function toCompletion(item: CodeSuggestion, index: number, count: number, insertFrom: number): CodeCompletion {
  const lines = item.insert.split('\n')
  return {
    label: item.label,
    detail: item.parameters + (item.overloads ? ` +${item.overloads}` : ''),
    returns: item.type,
    isObsolete: item.isObsolete,
    type: ICONS[item.kind],
    // The server knows what is close: locals first, then members, then everything else.
    boost: 60 - (index / Math.max(1, count)) * 100,
    commitCharacters: item.insert ? undefined : item.kind === 'method' ? ['('] : ['.'],
    // The body is the line before the last.
    apply: item.insert ? (view, _, __, to) => insertLines(view, insertFrom, to, lines, lines.length - 2) : undefined,
  }
}

function suggest(help: CodeHelp) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const { state, pos } = context
    if (state.readOnly) return null
    const before = state.sliceDoc(state.doc.lineAt(pos).from, pos)
    const word = /[\p{L}\p{N}_@]*$/u.exec(before)![0]
    const isAfterDot = /(\.|->|::)\s*$/.test(before.slice(0, before.length - word.length))
    const canStart = word || isAfterDot || /\b(override|new|using|is|as)\s+$|\[$/.test(before)
    if ((!context.explicit && !canStart) || /^\d/.test(word)) return null

    const found = await help.suggestions(state.doc, pos).catch(() => null)
    if (!found || context.aborted) return null
    const options: CodeCompletion[] = found.items.map((x, i) => toCompletion(x, i, found.items.length, found.insertFrom))
    if (found.isOpen) options.push(...WORDS.filter((x) => !x.place || x.place === (found.isInType ? 'type' : 'method')))
    if (found.isInType && word && canStartMethod(before.slice(0, before.length - word.length))) options.push(...(await hookSuggestions()))
    if (!options.length) return null
    const from = pos - word.length
    return { from: found.items.length ? found.from : from, options, validFor: found.isCut ? undefined : /^@?[\p{L}\p{N}_]*$/u }
  }
}

const suggestionLook = {
  icons: true,
  optionClass: (x: CodeCompletion) => (x.isObsolete ? 'is-obsolete' : ''),
  addToOptions: [{ position: 90, render: (x: CodeCompletion) => (x.returns ? el('span', 'cm-completionReturns', x.returns) : null) }],
}

// ---------- Errors while typing ----------

/** Carbon only lets a plugin use the types of another one that it requires. */
function missingPlugin({ id, message }: CodeProblem, plugins: string[]) {
  if (id !== 'CS0246' && id !== 'CS0103') return undefined
  const name = /'([\p{L}\p{N}_]+)/u.exec(message)?.[1]
  return plugins.find((x) => x === name)
}

function toDiagnostic(problem: CodeProblem, length: number, plugins: string[], canEdit: boolean): Diagnostic {
  const plugin = missingPlugin(problem, plugins)
  return {
    from: Math.min(problem.from, length),
    to: Math.min(problem.to, length),
    severity: problem.isError ? 'error' : 'warning',
    message: plugin ? `${plugin} is another plugin. To use its types, this one has to require it.` : problem.message,
    source: problem.id,
    actions: !canEdit ? [] : [
      ...(plugin ? [{ name: `Require ${plugin}`, apply: (view: EditorView) => view.dispatch(requireChange(view.state, plugin)) }] : []),
      ...problem.namespaces.map((x) => ({ name: `Add using ${x}`, apply: (view: EditorView) => view.dispatch(usingChange(view.state, x)) })),
    ],
  }
}

/** Goes over the text shortly after the last key. */
const checker = (help: CodeHelp, shown: Shown) =>
  ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | undefined
      private isGone = false
      constructor(private readonly view: EditorView) {
        this.plan(0)
      }
      update(update: ViewUpdate) {
        if (update.docChanged) this.plan(450)
      }
      private plan(wait: number) {
        clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.check(), wait)
      }
      private async check() {
        const { doc } = this.view.state
        const plugins = shown.plugins()
        const problems = await help.problems(doc).catch(() => null)
        if (!problems || this.isGone || this.view.state.doc !== doc) return
        this.view.dispatch(setDiagnostics(this.view.state, problems.map((x) => toDiagnostic(x, doc.length, plugins, !this.view.state.readOnly)).sort((a, b) => a.from - b.from)))
        const errors = problems.filter((x) => x.isError).length
        shown.problems({ errors, warnings: problems.length - errors })
      }
      destroy() {
        this.isGone = true
        clearTimeout(this.timer)
      }
    }
  )

// ---------- What something is ----------

const describe = (help: CodeHelp) =>
  hoverTooltip(
    async (view, pos): Promise<Tooltip | null> => {
      const { doc } = view.state
      const found = await help.description(doc, pos).catch(() => null)
      if (!found || view.state.doc !== doc) return null
      return {
        pos: found.from,
        end: found.to,
        above: true,
        create: () => {
          const code = el('code', '', colored(found.code))
          if (found.overloads) code.append(el('small', '', ` +${plural(found.overloads, 'more version')}`))
          const box = el('div', 'cm-code-hover', code)
          if (found.summary) box.append(el('p', '', found.summary))
          if (found.obsolete !== null) box.append(el('p', 'is-warning', `Not to be used anymore. ${found.obsolete}`))
          if (found.assembly) box.append(el('small', '', `From ${found.assembly}`))
          return { dom: box }
        },
      }
    },
    { hoverTime: 350 }
  )

// ---------- The parameters of a call ----------

const setSignatures = StateEffect.define<CodeSignatures | null>()
const turnSignature = StateEffect.define<number>()

function signatureTooltip(found: CodeSignatures): Tooltip {
  return {
    pos: found.from,
    above: true,
    create(view) {
      const item = found.items[found.active]
      const code = el('code', '', colored(item.before))
      item.parameters.forEach((x, i) => {
        if (i) code.append(', ')
        code.append(el('span', i === found.activeParameter ? 'is-active' : '', colored(x)))
      })
      code.append(item.after)
      const box = el('div', 'cm-code-hover cm-signature', code)
      if (found.items.length > 1) {
        const turn = (by: number, sign: string, label: string) => {
          const button = el('button', '', sign) as HTMLButtonElement
          button.type = 'button'
          button.title = button.ariaLabel = label
          // Without this the text would lose the focus.
          button.onmousedown = (event) => {
            event.preventDefault()
            view.dispatch({ effects: turnSignature.of(by) })
          }
          return button
        }
        box.prepend(el('div', 'cm-signature-count', turn(-1, '‹', 'The version before'), `${found.active + 1} of ${found.items.length}`, turn(1, '›', 'The next version')))
      }
      if (item.summary) box.append(el('p', '', item.summary))
      return { dom: box }
    },
  }
}

const signatures = StateField.define<{ found: CodeSignatures; tooltip: Tooltip } | null>({
  create: () => null,
  update(value, transaction) {
    let found = value?.found ?? null
    if (found && transaction.docChanged) found = { ...found, from: transaction.changes.mapPos(found.from) }
    for (const effect of transaction.effects) {
      if (effect.is(setSignatures)) found = effect.value
      if (effect.is(turnSignature) && found) found = { ...found, active: (found.active + effect.value + found.items.length) % found.items.length }
    }
    if (found === value?.found) return value ?? null
    return found && { found, tooltip: signatureTooltip(found) }
  },
  provide: (field) => showTooltip.from(field, (x) => x?.tooltip ?? null),
})

const signatureFinder = (help: CodeHelp) =>
  ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | undefined
      constructor(private readonly view: EditorView) {}
      update(update: ViewUpdate) {
        if (update.focusChanged && !update.view.hasFocus) return this.plan(true)
        if (!update.docChanged && !update.selectionSet) return
        const isOpen = !!update.state.field(signatures)
        let isStarting = false
        if (update.transactions.some((x) => x.isUserEvent('input'))) update.changes.iterChanges((_from, _to, _start, _end, text) => (isStarting ||= /[(,[]/.test(text.toString())))
        if (isOpen || isStarting) this.plan()
      }
      plan(isEnd = false) {
        clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.find(isEnd), isEnd ? 0 : 80)
      }
      private async find(isEnd: boolean) {
        const { doc, selection } = this.view.state
        const found = isEnd || !selection.main.empty ? null : await help.signatures(doc, selection.main.head).catch(() => null)
        // Another question is on its way then.
        if (this.view.state.doc !== doc || !this.view.state.selection.eq(selection)) return
        if (found || this.view.state.field(signatures)) this.view.dispatch({ effects: setSignatures.of(found) })
      }
      destroy() {
        clearTimeout(this.timer)
      }
    }
  )

// ---------- Putting it together ----------

export interface CodeActions {
  extension: Extension
  goToDefinition: (view: EditorView) => void
  findUses: (view: EditorView) => void
  rename: (view: EditorView) => void
  removeUsings: (view: EditorView) => void
}

export function select(view: EditorView, from: number, to = from) {
  const end = Math.min(to, view.state.doc.length)
  view.dispatch({ selection: { anchor: Math.min(from, end), head: end }, effects: EditorView.scrollIntoView(Math.min(from, end), { y: 'center' }) })
  view.focus()
}

export function codeActions(help: CodeHelp, shown: Shown): CodeActions {
  /** Asks something and says so when it doesn't work. */
  const run = (work: (view: EditorView, doc: Text, at: number) => Promise<void>) => (view: EditorView) => {
    work(view, view.state.doc, view.state.selection.main.head).catch((error: unknown) => toast('bad', messageOf(error)))
  }
  const isSame = (view: EditorView, doc: Text) => {
    if (view.state.doc === doc) return true
    toast('bad', 'The text changed in the meantime. Try again.')
    return false
  }

  const goToDefinition = run(async (view, doc, at) => {
    const found = await help.definition(doc, at)
    if (view.state.doc !== doc) return
    if (!found) toast('bad', 'There is no definition to go to here')
    else if (found.kind === 'here') select(view, found.at)
    else if (found.kind === 'file') shown.file(found.path, found.line, found.column)
    else shown.code(found)
  })

  const findUses = run(async (view, doc, at) => {
    const found = await help.uses(doc, at)
    if (view.state.doc !== doc) return
    if (found) shown.uses(found)
    else toast('bad', 'There is nothing to look for here')
  })

  const rename = run(async (view, doc, at) => {
    if (view.state.readOnly) return void toast('bad', 'This file is only to read')
    const found = await help.uses(doc, at)
    if (!found || view.state.doc !== doc) return void toast('bad', 'There is nothing to rename here')
    if (!found.canRename) return void toast('bad', `${found.name} isn’t from this plugin, so it can’t get another name`)
    if (found.items.some((x) => x.path)) return void toast('bad', `Other files of this plugin use ${found.name} too. Renaming only works within one file.`)
    const name = (await ask({ title: `Rename ${found.name}`, text: `Changes it in ${plural(found.items.length, 'place')}. Nothing is saved yet.`, confirm: 'Rename', input: { label: 'New name', value: found.name, maxLength: 200 } }))?.trim()
    if (!name || name === found.name) return view.focus()
    if (!isName(name)) return void toast('bad', `“${name}” can’t be a name in C#`)
    if (!isSame(view, doc) || view.state.readOnly) return
    view.dispatch({ changes: found.items.map((x) => ({ from: x.from, to: x.from + x.length, insert: name })), userEvent: 'input.rename' })
    view.focus()
  })

  const removeUsings = run(async (view, doc) => {
    const lines = await help.unusedUsings(doc)
    if (!lines || view.state.readOnly || !isSame(view, doc)) return
    if (!lines.length) return void toast('good', 'Every using is needed')
    view.dispatch({ changes: lines.map((x) => doc.line(x + 1)).map((x) => ({ from: x.from, to: Math.min(doc.length, x.to + 1) })), userEvent: 'delete' })
    toast('good', `Removed ${plural(lines.length, 'using')}`)
  })

  const finder = signatureFinder(help)
  const key = (command: (view: EditorView) => void) => (view: EditorView) => (command(view), true)
  const extension = [
    autocompletion({ override: [suggest(help)], ...suggestionLook }),
    checker(help, shown),
    describe(help),
    signatures,
    finder,
    Prec.high(
      keymap.of([
        { key: 'F12', preventDefault: true, run: key(goToDefinition), shift: key(findUses) },
        { key: 'F2', preventDefault: true, run: key(rename) },
        { key: 'Mod-Shift-Space', preventDefault: true, run: (view) => (view.plugin(finder)?.plan(), true) },
      ])
    ),
    // After the suggestions, which Escape closes first.
    Prec.low(keymap.of([{ key: 'Escape', run: (view) => !!view.state.field(signatures) && (view.dispatch({ effects: setSignatures.of(null) }), true) }])),
    // Ctrl and a click goes to where something is from, so another cursor needs Alt.
    EditorView.clickAddsSelectionRange.of((event) => event.altKey),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (event.button !== 0 || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return false
        const at = view.posAtCoords(event)
        if (at === null) return false
        event.preventDefault()
        view.dispatch({ selection: EditorSelection.cursor(at) })
        goToDefinition(view)
        return true
      },
    }),
  ]
  return { extension, goToDefinition, findUses, rename, removeUsings }
}
