import { autocompletion, closeBrackets, closeBracketsKeymap, completeAnyWord, completionKeymap, type CompletionContext } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab, lineComment, lineUncomment, toggleTabFocusMode } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, indentUnit, language, syntaxHighlighting, unfoldAll } from '@codemirror/language'
import { forEachDiagnostic, lintGutter, lintKeymap, setDiagnosticsEffect } from '@codemirror/lint'
import { Chunk } from '@codemirror/merge'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField, type Extension, type RangeSet, type Text } from '@codemirror/state'
import { Decoration, drawSelection, dropCursor, EditorView, gutter, GutterMarker, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection, crosshairCursor, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { foldMembers, toggleAll, toggleBlock } from './folding'
import { logTags } from './languages'
import { scrollMarks } from './scroll-marks'

// ---------- Looks ----------

const theme = EditorView.theme(
  {
    '&': { height: '100%', color: 'var(--text)', backgroundColor: 'var(--bg-sunken)', fontSize: '13px' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6', paddingTop: '8px', overscrollBehavior: 'contain' },
    '.cm-content': { padding: '0 0 40vh', caretColor: 'var(--ember)' },
    '&.cm-merge-a .cm-content, &.cm-merge-b .cm-content': { paddingBottom: '10px' },
    '.cm-line': { padding: '0 16px 0 8px' },
    '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--ember)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgb(255 91 56 / 0.24)' },
    '.cm-activeLine': { backgroundColor: 'rgb(255 255 255 / 0.03)' },
    '.cm-selectionMatch': { backgroundColor: 'rgb(127 169 201 / 0.2)', borderRadius: 'var(--radius)' },
    '&.cm-focused .cm-matchingBracket': { backgroundColor: 'rgb(255 91 56 / 0.2)', color: 'inherit', outline: '1px solid var(--ember-line)', borderRadius: 'var(--radius)' },
    '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'rgb(239 107 98 / 0.25)' },

    '.cm-gutters': { backgroundColor: 'var(--bg-sunken)', color: '#6d675f', border: 'none', paddingLeft: '4px' },
    '.cm-lineNumbers .cm-gutterElement': { minWidth: '40px', padding: '0 6px 0 4px' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
    '.cm-foldGutter .cm-gutterElement': { width: '14px', color: 'var(--faint)', cursor: 'pointer', opacity: '0', transition: 'opacity 0.15s' },
    '.cm-gutters:hover .cm-foldGutter .cm-gutterElement, .cm-foldGutter .cm-gutterElement:has(.is-folded)': { opacity: '1' },
    '.cm-foldPlaceholder': { margin: '0 4px', padding: '0 6px', border: '1px solid var(--line-strong)', borderRadius: 'var(--radius)', backgroundColor: 'var(--raised)', color: 'var(--muted)' },
    '.cm-gutter-lint': { width: '14px' },
    '.cm-gutter-lint .cm-gutterElement': { padding: '0' },

    '.cm-changes': { width: '3px', marginRight: '3px' },
    '.cm-changes .cm-gutterElement': { padding: '0' },
    '.is-added, .is-changed': { height: '100%', backgroundColor: 'var(--good)' },
    '.is-changed': { backgroundColor: 'var(--info)' },
    '.is-removed': { height: '0', borderLeft: '5px solid var(--bad)', borderBlock: '4px solid transparent', transform: 'translateY(-4px)' },

    '.cm-guides': { backgroundImage: 'repeating-linear-gradient(to right, rgb(255 255 255 / 0.07) 0 1px, transparent 1px var(--guide))', backgroundSize: 'var(--guides) 100%', backgroundRepeat: 'no-repeat', backgroundOrigin: 'content-box' },

    '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--text)', fontFamily: 'var(--font)' },
    '.cm-panels-top': { borderBottom: '1px solid var(--line)' },
    '.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
    '.cm-panel.cm-search, .cm-panel.cm-gotoLine': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '8px 40px 8px 12px', fontSize: '13px' },
    '.cm-panel.cm-search br': { display: 'none' },
    '@media (min-width: 1000px)': {
      '.cm-panel.cm-search': { display: 'grid', gridTemplateColumns: '260px repeat(6, max-content)', columnGap: '8px' },
      '.cm-panel.cm-search input[name=replace]': { gridColumn: '1' },
      '.cm-panel.cm-search .cm-textfield': { width: '100%' },
    },
    '.cm-panel.cm-search label, .cm-panel.cm-gotoLine label': { display: 'inline-flex', alignItems: 'center', gap: '5px', margin: '0', fontSize: '13px', color: 'var(--muted)', textTransform: 'capitalize' },
    '.cm-textfield': { minHeight: '30px', margin: '0 !important', padding: '3px 9px', border: '1px solid var(--line-strong)', borderRadius: 'var(--radius)', backgroundColor: 'var(--bg-sunken)', color: 'var(--text)', fontSize: '13px', width: '220px' },
    '.cm-button': { minHeight: '30px', margin: '0 !important', padding: '0 11px', border: '1px solid var(--line-strong)', borderRadius: 'var(--radius)', background: 'var(--raised)', color: 'var(--text)', fontSize: '13px', textTransform: 'capitalize' },
    '.cm-button:hover': { borderColor: 'var(--faint)' },
    '.cm-panel input[type=checkbox]': { accentColor: 'var(--ember-deep)', margin: '0' },
    '.cm-panel.cm-search [name=close], .cm-panel .cm-dialog-close': { position: 'absolute', top: '7px', right: '8px', width: '30px', height: '30px', color: 'var(--muted)', fontSize: '20px', cursor: 'pointer' },
    '.cm-searchMatch': { backgroundColor: 'rgb(224 171 79 / 0.28)', borderRadius: 'var(--radius)' },
    '.cm-searchMatch-selected': { backgroundColor: 'rgb(255 91 56 / 0.5)' },

    '.cm-tooltip': { overflow: 'hidden', border: '1px solid var(--line-strong)', borderRadius: 'var(--radius-large)', backgroundColor: 'var(--surface)', color: 'var(--text)', boxShadow: '0 14px 40px rgb(0 0 0 / 0.5)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { padding: '4px', fontFamily: 'var(--mono)', fontSize: '12.5px', maxHeight: '260px' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px', borderRadius: 'var(--radius)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--ember-tint)', color: 'var(--text)' },
    '.cm-completionMatchedText': { color: 'var(--ember-hover)', textDecoration: 'none' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li:has(.cm-completionReturns)': { display: 'flex', gap: '6px', alignItems: 'baseline' },
    '.cm-completionReturns': { flex: '1', paddingLeft: '18px', color: 'var(--faint)', textAlign: 'right' },
    '.is-obsolete .cm-completionLabel': { textDecoration: 'line-through', color: 'var(--faint)' },
    '.cm-tooltip.cm-completionInfo': { padding: '9px 12px', maxWidth: '340px', fontFamily: 'var(--font)', fontSize: '13.5px' },
    '.cm-code-hover': { maxWidth: 'min(640px, 86vw)', padding: '9px 12px', fontFamily: 'var(--font)', fontSize: '13.5px' },
    '.cm-code-hover code': { padding: '0', border: '0', background: 'none', color: 'inherit', fontFamily: 'var(--mono)', fontSize: '12.5px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
    '.cm-code-hover p': { margin: '6px 0 0', color: 'var(--muted)' },
    '.cm-code-hover p.is-warning': { color: 'var(--warn)' },
    '.cm-code-hover small': { color: 'var(--faint)', fontSize: '12.5px' },
    '.cm-code-hover > small': { display: 'block', marginTop: '6px' },
    '.cm-signature code .is-active': { borderBottom: '2px solid var(--ember)', fontWeight: '700' },
    '.cm-signature-count': { float: 'left', marginRight: '10px', color: 'var(--faint)', fontSize: '12.5px' },
    '.cm-signature-count button': { width: '20px', color: 'var(--muted)', cursor: 'pointer' },
    '.cm-completionDetail': { color: 'var(--faint)', fontStyle: 'normal' },
    '.cm-completionIcon': { width: '18px', color: 'var(--faint)' },
    '.cm-diagnostic': { padding: '7px 12px', borderLeft: '3px solid var(--bad)', fontFamily: 'var(--font)', fontSize: '13.5px' },
    '.cm-diagnostic-warning': { borderLeftColor: 'var(--warn)' },
    '.cm-diagnosticAction': { margin: '6px 8px 0 0', padding: '3px 9px', border: '1px solid var(--line-strong)', borderRadius: 'var(--radius)', backgroundColor: 'var(--raised)', color: 'var(--text)', fontSize: '12.5px', cursor: 'pointer' },
    '.cm-error-line, .cm-error-line.cm-activeLine': { backgroundColor: 'rgb(239 107 98 / 0.13)' },
    '.cm-error-note': { marginLeft: '3ch', color: 'var(--bad)', fontFamily: 'var(--font)', fontSize: '12.5px', opacity: '0.85', pointerEvents: 'none', userSelect: 'none' },
    '.cm-diagnosticText': { display: 'block', maxWidth: '640px' },
    '.cm-diagnosticSource': { color: 'var(--faint)' },
    '.cm-panel.cm-panel-lint ul [aria-selected]': { backgroundColor: 'var(--raised)' },

    '&.cm-merge-b .cm-changedLine, .cm-insertedLine': { backgroundColor: 'rgb(127 191 122 / 0.1)' },
    '&.cm-merge-a .cm-changedLine, .cm-deletedChunk': { backgroundColor: 'rgb(239 107 98 / 0.1)' },
    '&.cm-merge-b .cm-changedText, &.cm-merge-b .cm-insertedText': { background: 'rgb(127 191 122 / 0.28)', borderRadius: 'var(--radius)' },
    '&.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText': { background: 'rgb(239 107 98 / 0.3)', borderRadius: 'var(--radius)' },
    '.cm-collapsedLines': { background: 'var(--surface)', color: 'var(--muted)', fontFamily: 'var(--font)' },
  },
  { dark: true }
)

export const palette = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: '#ff8467' },
  { tag: [t.controlKeyword, t.moduleKeyword], color: '#e58bb0' },
  { tag: [t.typeName, t.className, t.namespace], color: '#7fb8c9' },
  { tag: t.standard(t.typeName), color: '#ff8467' },
  { tag: [t.string, t.character, t.special(t.string)], color: '#a3c987' },
  { tag: [t.escape, t.regexp, t.special(t.brace)], color: '#e0ab4f' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: '#e6b574' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: '#ecd9a0' },
  { tag: [t.propertyName, t.attributeName], color: '#c9c2f0' },
  { tag: [t.variableName, t.definition(t.variableName)], color: '#ece8e2' },
  { tag: [t.annotation, t.meta], color: '#b9a6e8' },
  { tag: t.processingInstruction, color: '#a08fc4' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#857e75', fontStyle: 'italic' },
  { tag: t.docComment, color: '#7d9471', fontStyle: 'italic' },
  { tag: [t.punctuation, t.bracket, t.operator, t.separator], color: '#b0a9a0' },
  { tag: [t.tagName, t.angleBracket], color: '#ff8467' },
  { tag: t.heading, color: '#ff8467', fontWeight: '650' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: [t.link, t.url], color: '#7fa9c9', textDecoration: 'underline' },
  { tag: t.invalid, color: '#ef6b62' },
  { tag: logTags.time, color: '#857e75' },
  { tag: logTags.info, color: '#7fa9c9' },
  { tag: logTags.warning, color: '#e0ab4f', fontWeight: '600' },
  { tag: logTags.error, color: '#ef6b62', fontWeight: '600' },
  { tag: logTags.source, color: '#7fb8c9' },
])

/** What every view of text here has, also the ones that compare. */
export const look: Extension = [theme, syntaxHighlighting(palette), EditorState.tabSize.of(4)]

// ---------- Lines that changed since the last save ----------

/** The text that is on the server. */
export const setSaved = StateEffect.define<Text>()
export const savedText = StateField.define<Text>({
  create: (state) => state.doc,
  update: (value, transaction) => transaction.effects.reduce((current, x) => (x.is(setSaved) ? x.value : current), value),
})

class ChangeMarker extends GutterMarker {
  constructor(readonly kind: string) {
    super()
  }
  override eq(other: ChangeMarker) {
    return other.kind === this.kind
  }
  override toDOM() {
    const mark = document.createElement('div')
    mark.className = `is-${this.kind}`
    return mark
  }
}
const MARKERS = { added: new ChangeMarker('added'), changed: new ChangeMarker('changed'), removed: new ChangeMarker('removed') }

function findChanges(saved: Text, doc: Text) {
  const builder = new RangeSetBuilder<GutterMarker>()
  if (saved.eq(doc)) return builder.finish()
  let last = -1
  for (const chunk of Chunk.build(saved, doc, { scanLimit: 500, timeout: 200 })) {
    const isRemoved = chunk.fromB === chunk.toB
    const marker = isRemoved ? MARKERS.removed : chunk.fromA === chunk.toA ? MARKERS.added : MARKERS.changed
    let at = doc.lineAt(Math.min(chunk.fromB, doc.length)).from
    const end = isRemoved ? at : Math.min(chunk.toB - 1, doc.length)
    while (at <= end) {
      if (at > last) builder.add((last = at), at, marker)
      const next = doc.lineAt(at).to + 1
      if (next > doc.length) break
      at = next
    }
  }
  return builder.finish()
}

const setChanges = StateEffect.define<RangeSet<GutterMarker>>()
const changes = StateField.define<RangeSet<GutterMarker>>({
  create: (state) => findChanges(state.field(savedText), state.doc),
  update: (value, transaction) => transaction.effects.reduce((current, x) => (x.is(setChanges) ? x.value : current), value.map(transaction.changes)),
})
const changeFinder = ViewPlugin.fromClass(
  class {
    private timer: ReturnType<typeof setTimeout> | undefined
    constructor(private readonly view: EditorView) {
      this.plan()
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.startState.field(savedText) !== update.state.field(savedText)) this.plan()
    }
    private plan() {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.view.dispatch({ effects: setChanges.of(findChanges(this.view.state.field(savedText), this.view.state.doc)) }), 120)
    }
    destroy() {
      clearTimeout(this.timer)
    }
  }
)

// ---------- Lines that show how deep it is ----------

function guidesOf(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const { tabSize, doc } = view.state
  const step = view.state.facet(indentUnit).startsWith('\t') ? tabSize : view.state.facet(indentUnit).length
  for (const { from, to } of view.visibleRanges) {
    let depth = 0
    for (let at = from; at <= to; ) {
      const line = doc.lineAt(at)
      const space = /^[ \t]*/.exec(line.text)![0]
      // Empty lines go on with the depth of the one above.
      if (space.length < line.text.length) depth = [...space].reduce((sum, x) => (x === '\t' ? sum + tabSize - (sum % tabSize) : sum + 1), 0)
      if (depth > 0) builder.add(line.from, line.from, Decoration.line({ class: 'cm-guides', attributes: { style: `--guide:${step}ch;--guides:${depth}ch` } }))
      at = line.to + 1
    }
  }
  return builder.finish()
}
const guides = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = guidesOf(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.decorations = guidesOf(update.view)
    }
  },
  { decorations: (x) => x.decorations }
)

// ---------- Lines with errors ----------

/** What is wrong with a line, behind its text. */
class ErrorNote extends WidgetType {
  constructor(private readonly text: string) {
    super()
  }
  override eq(other: ErrorNote) {
    return other.text === this.text
  }
  override toDOM() {
    const note = document.createElement('span')
    note.className = 'cm-error-note'
    note.textContent = this.text
    // Screen readers get it from the text that is marked.
    note.ariaHidden = 'true'
    return note
  }
}

function errorLinesOf({ state }: EditorView): DecorationSet {
  const lines = new Map<number, string[]>()
  forEachDiagnostic(state, ({ severity, message }, from) => {
    if (severity !== 'error') return
    const line = state.doc.lineAt(from).number
    lines.set(line, [...(lines.get(line) ?? []), message])
  })
  const builder = new RangeSetBuilder<Decoration>()
  for (const [number, messages] of [...lines].sort(([a], [b]) => a - b)) {
    const { from, to } = state.doc.line(number)
    builder.add(from, from, Decoration.line({ class: 'cm-error-line' }))
    builder.add(to, to, Decoration.widget({ widget: new ErrorNote(messages.length > 1 ? `${messages[0]} (+${messages.length - 1})` : messages[0]), side: 1 }))
  }
  return builder.finish()
}
const errorLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = errorLinesOf(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.transactions.some((x) => x.effects.some((effect) => effect.is(setDiagnosticsEffect)))) this.decorations = errorLinesOf(update.view)
    }
  },
  { decorations: (x) => x.decorations }
)

// ---------- All of it ----------

/** Words from the text, without the one that is there already. */
async function completeOtherWords(context: CompletionContext) {
  const found = await completeAnyWord(context)
  const typed = found && context.state.sliceDoc(found.from, context.pos)
  return found && { ...found, options: found.options.filter((x) => x.label !== typed) }
}

/** Two keys after another, like in Visual Studio. Ctrl can stay down for the second one or not. */
const chord = (first: string, second: string, run: (view: EditorView) => boolean) => [`${first} ${second}`, `${first} ${first.split('-')[0]}-${second}`].map((key) => ({ key, preventDefault: true, run }))
const chords = [
  ...chord('Ctrl-m', 'o', foldMembers),
  ...chord('Ctrl-m', 'm', toggleBlock),
  ...chord('Ctrl-m', 'l', toggleAll),
  ...chord('Ctrl-m', 'p', unfoldAll),
  ...chord('Mod-k', 'c', lineComment),
  ...chord('Mod-k', 'u', lineUncomment),
  // It had Ctrl-m to itself, and a key can't be both.
  { key: 'Shift-Alt-m', run: toggleTabFocusMode },
]

export const languagePart = new Compartment()
export const wrapPart = new Compartment()
const editPart = new Compartment()
/** Lets a file be changed, or only be read. */
export const editing = (isOn: boolean) => editPart.reconfigure(EditorState.readOnly.of(!isOn))
/** Help from the server, for the languages it knows. */
export const codePart = new Compartment()
export const wrapping = (isOn: boolean) => (isOn ? EditorView.lineWrapping : [])

/** What the file uses already. */
export function indentOf(text: string) {
  const counts = new Map<string, number>()
  let previous = 0
  for (const line of text.slice(0, 60_000).split('\n')) {
    const [space] = /^[ \t]*/.exec(line)!
    if (space.length === line.trimEnd().length) continue
    if (space.startsWith('\t')) counts.set('\t', (counts.get('\t') ?? 0) + 1)
    else {
      const step = space.length - previous
      if (step === 2 || step === 4 || step === 8) counts.set(' '.repeat(step), (counts.get(' '.repeat(step)) ?? 0) + 1)
      previous = space.length
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '\t'
}

export function createState(options: { text: string; language: Extension; canEdit: boolean; isWrapping: boolean; onSave: () => void; onUpdate: (update: ViewUpdate) => void }) {
  return EditorState.create({
    doc: options.text,
    extensions: [
      look,
      savedText,
      changes,
      changeFinder,
      lintGutter(),
      lineNumbers(),
      foldGutter({
        markerDOM(isOpen) {
          const mark = document.createElement('span')
          mark.textContent = isOpen ? '⌄' : '›'
          if (!isOpen) mark.className = 'is-folded'
          return mark
        },
      }),
      gutter({ class: 'cm-changes', markers: (view) => view.state.field(changes) }),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      editPart.of(EditorState.readOnly.of(!options.canEdit)),
      indentUnit.of(indentOf(options.text)),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ icons: true }),
      EditorState.languageData.of((state) => (state.facet(language) && state.facet(language)!.name !== 'log' ? [{ autocomplete: completeOtherWords }] : [])),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      guides,
      errorLines,
      scrollMarks,
      keymap.of([
        { key: 'Mod-s', preventDefault: true, run: () => (options.onSave(), true) },
        ...closeBracketsKeymap,
        ...chords,
        ...defaultKeymap.filter((x) => x.run !== toggleTabFocusMode),
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab,
      ]),
      languagePart.of(options.language),
      codePart.of([]),
      wrapPart.of(wrapping(options.isWrapping)),
      EditorView.updateListener.of(options.onUpdate),
    ],
  })
}
