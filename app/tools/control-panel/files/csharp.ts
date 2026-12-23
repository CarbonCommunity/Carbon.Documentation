import { completeFromList, snippetCompletion, type Completion } from '@codemirror/autocomplete'
import { LanguageSupport, StreamLanguage, indentService, type StringStream } from '@codemirror/language'
import { countColumn } from '@codemirror/state'
import { foldByIndent } from './folding'

/** C# as plugins use it. Works line by line without a real parser, so what is a type is a good guess. */

const words = (text: string) => new Set(text.split(' '))
const CONTROL = words('if else switch case default for foreach while do break continue return goto yield try catch finally throw await when')
const TYPES = words('bool byte sbyte char decimal double float int uint long ulong short ushort nint nuint object string void dynamic var')
const CONSTANTS = words('true false null')
const KEYWORDS = words(
  'abstract as async base checked class const delegate enum event explicit extern fixed get implicit in init interface internal is lock namespace new not and or operator out override params partial private protected public readonly record ref required sealed set sizeof stackalloc static struct this typeof unchecked unsafe using virtual volatile where with global nameof value'
)
/** A type comes after these. */
const BEFORE_TYPE = words('class struct interface enum record new as is typeof')

/** Words of a query, which are nothing special anywhere else. A name can come after them too. */
const QUERY = words('from select orderby ascending descending group by into join on equals let')

type Context = { kind: 'comment' } | { kind: 'hole'; depth: number } | { kind: 'string'; quotes: number; isVerbatim: boolean; dollars: number }

interface State {
  contexts: Context[]
  /** The last word or sign that wasn't a space or comment. */
  last: string
  /** In the brackets of an attribute. */
  isAttribute: boolean
}

function readString(stream: StringStream, state: State, context: Extract<Context, { kind: 'string' }>) {
  const start = stream.pos
  const isRaw = context.quotes >= 3
  while (!stream.eol()) {
    if (isRaw) {
      if (stream.match('"'.repeat(context.quotes))) {
        state.contexts.pop()
        return 'string'
      }
    } else if (context.isVerbatim) {
      if (stream.match('""')) continue
      if (stream.eat('"')) {
        state.contexts.pop()
        return 'string'
      }
    } else {
      if (stream.peek() === '\\') {
        if (stream.pos > start) return 'string'
        stream.match(/^\\(u[\da-fA-F]{4}|x[\da-fA-F]{1,4}|U[\da-fA-F]{8}|.)?/)
        return 'escape'
      }
      if (stream.eat('"')) {
        state.contexts.pop()
        return 'string'
      }
    }
    if (context.dollars && stream.peek() === '{') {
      if (!isRaw && stream.match('{{')) continue
      if (!isRaw || stream.match('{'.repeat(context.dollars), false)) {
        if (stream.pos > start) return 'string'
        stream.match('{'.repeat(isRaw ? context.dollars : 1))
        state.contexts.push({ kind: 'hole', depth: 0 })
        state.last = '{'
        return 'special.brace'
      }
    }
    stream.next()
  }
  // Only these two kinds go on in the next line.
  if (!isRaw && !context.isVerbatim) state.contexts.pop()
  return 'string'
}

function readWord(stream: StringStream, state: State, word: string) {
  const before = state.last
  state.last = word
  if (CONSTANTS.has(word)) return 'bool'
  if (before !== '.') {
    if (CONTROL.has(word)) return 'controlKeyword'
    if (TYPES.has(word)) return 'typeName.standard'
    // These are words only in some places.
    if (KEYWORDS.has(word) && !(/^(value|get|set|init|record|where|with|not|and|or|global|required)$/.test(word) && stream.match(/^\s*[.(=]/, false) && word !== 'not')) return 'keyword'
  }
  if (state.isAttribute && (before === '[' || before === ',') && /^\p{Lu}/u.test(word)) return 'annotation'
  if (BEFORE_TYPE.has(before)) return 'typeName'
  if (stream.match(/^\s*(<[\w\s,.<>[\]?]*>)?\s*\(/, false)) return 'variableName.function'
  if (/^\p{Lu}/u.test(word)) {
    // "Item item", "List<Item>", "Item[] items", "Item? item", ": Item {"
    if (stream.match(/^\s*(<[\w\s,.<>[\]?()]*>)?(\[,*\])*\??\s+[\p{L}_@]/u, false) && !stream.match(/^\s+(is|as|in|and|or|when|with|switch|where|select|orderby|ascending|descending|into|on|equals|group|join|by|let|from)\b/, false)) return 'typeName'
    if (stream.match(/^(<[\w\s,.<>[\]?()]*>|\[,*\])/, false)) return 'typeName'
    if (before === ':' || (before === '<' && stream.match(/^\??(\[,*\])*[,>.]/, false))) return 'typeName'
    if (before !== '.' && stream.match(/^\s*\./, false)) return 'typeName'
  }
  // "ezEvents events;" and "Dictionary<ulong, Player>": plugins often have a class that starts small.
  if (before !== '.' && !QUERY.has(word) && stream.match(/^(\??|<[\w\s,.<>[\]?()]*>)(\[,*\])*\s+@?[\p{L}_][\p{L}\p{N}_]*\s*([;=,){]|$)/u, false) && !stream.match(/^\s+(is|as|in|and|or|when|with|switch|where|ascending|descending|into|by|on|equals)\b/, false)) return 'typeName'
  if (/^\p{Lu}/u.test(word) && /^[<,.]$/.test(before) && stream.match(/^\??(\[,*\])*>+[\s\w({;,.)>[?]/, false)) return 'typeName'
  return before === '.' ? 'propertyName' : 'variableName'
}

function token(stream: StringStream, state: State): string | null {
  const context = state.contexts.at(-1)
  if (context?.kind === 'comment') {
    if (stream.skipTo('*/')) {
      stream.match('*/')
      state.contexts.pop()
    } else stream.skipToEnd()
    return 'blockComment'
  }
  if (context?.kind === 'string') return readString(stream, state, context)

  const isStart = stream.sol()
  if (stream.eatSpace()) {
    if (isStart && stream.peek() === '#') {
      stream.skipToEnd()
      return 'processingInstruction'
    }
    return null
  }
  if (isStart && stream.peek() === '#') {
    stream.skipToEnd()
    return 'processingInstruction'
  }
  if (stream.match('//')) {
    const isDoc = stream.eat('/')
    stream.skipToEnd()
    return isDoc ? 'docComment' : 'lineComment'
  }
  if (stream.match('/*')) {
    state.contexts.push({ kind: 'comment' })
    return token(stream, state) ?? 'blockComment'
  }

  const raw = stream.match(/^(\$*)("{3,})/) as RegExpMatchArray | null
  const opening = raw ?? (stream.match(/^([$@]{0,2})(")/) as RegExpMatchArray | null)
  if (opening) {
    const string = { kind: 'string', quotes: opening[2].length, isVerbatim: opening[1].includes('@'), dollars: opening[1].replaceAll('@', '').length } as const
    state.contexts.push(string)
    state.last = '"'
    return 'string'
  }
  if (stream.match(/^'(\\[^']+|[^\\'])'/)) return 'character'
  if (stream.match(/^(0[xX][\da-fA-F_]+|0[bB][01_]+|(\d[\d_]*)?\.?\d[\d_]*([eE][+-]?\d+)?)[fFdDmMuUlL]*/)) {
    state.last = '0'
    return 'number'
  }
  const word = stream.match(/^@?[\p{L}_][\p{L}\p{N}_]*/u) as RegExpMatchArray | null
  if (word) return readWord(stream, state, word[0])

  const sign = stream.next()!
  if (sign === '[') state.isAttribute = /^([;{}\]]|)$/.test(state.last) || (state.last === '(' && !!stream.match(/^\p{Lu}\w*\]/u, false))
  if (context?.kind === 'hole') {
    if (sign === '{') context.depth++
    if (sign === '}' && context.depth-- === 0) {
      state.contexts.pop()
      state.last = '"'
      return 'special.brace'
    }
  }
  state.last = sign
  if (sign === ']') state.isAttribute = false
  if ('{}'.includes(sign)) return 'brace'
  if ('()'.includes(sign)) return 'paren'
  if ('[]'.includes(sign)) return 'squareBracket'
  if (';,.'.includes(sign)) return 'punctuation'
  return 'operator'
}

/** The same as the line above, one deeper after an opening bracket. */
const indent = indentService.of((context, pos) => {
  const { doc } = context.state
  const isBreak = context.simulatedBreak === pos
  let line = doc.lineAt(pos)
  let text = isBreak ? line.text.slice(0, pos - line.from) : ''
  while (!text.trim()) {
    if (line.number === 1) return 0
    line = doc.line(line.number - 1)
    text = line.text
  }
  const above = countColumn(text.slice(0, text.search(/\S/)), context.state.tabSize)
  const isOpen = /[{([]\s*(\/\/.*)?$/.test(text)
  const isClosing = /^\s*[}\])]/.test(context.textAfterPos(pos))
  if (isOpen === isClosing) return above
  return Math.max(0, above + (isOpen ? context.unit : -context.unit))
})

const language = StreamLanguage.define<State>({
  name: 'csharp',
  startState: () => ({ contexts: [], last: '', isAttribute: false }),
  copyState: (state) => ({ ...state, contexts: state.contexts.map((x) => ({ ...x })) }),
  token,
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{', '"', "'"] }, indentOnInput: /^\s*[{}\])]$/ },
})

/** `place` is where it makes sense: in a class or in a method. */
export interface Word extends Completion {
  place?: 'type' | 'method'
}
const snippet = (label: string, detail: string, type: string, template: string, place: Word['place']): Word => ({ ...snippetCompletion(template, { label, detail, type }), place })
const SNIPPETS = [
  snippet('chatcommand', 'chat command', 'function', '[ChatCommand("${name}")]\nprivate void ${Name}Command(BasePlayer player, string command, string[] args)\n{\n\t${}\n}', 'type'),
  snippet('consolecommand', 'console command', 'function', '[ConsoleCommand("${name}")]\nprivate void ${Name}Command(ConsoleSystem.Arg arg)\n{\n\t${}\n}', 'type'),
  snippet('timeronce', 'run later', 'function', 'timer.Once(${1f}, () =>\n{\n\t${}\n});', 'method'),
  snippet('foreach', 'loop', 'keyword', 'foreach (var ${item} in ${items})\n{\n\t${}\n}', 'method'),
  snippet('for', 'loop', 'keyword', 'for (int ${i} = 0; ${i} < ${count}; ${i}++)\n{\n\t${}\n}', 'method'),
  snippet('if', 'block', 'keyword', 'if (${condition})\n{\n\t${}\n}', 'method'),
]
/** The code help knows every hook. These are for servers without it. */
const HOOKS = [
  snippet('OnServerInitialized', 'hook', 'function', 'private void OnServerInitialized()\n{\n\t${}\n}', 'type'),
  snippet('OnPlayerConnected', 'hook', 'function', 'private void OnPlayerConnected(BasePlayer player)\n{\n\t${}\n}', 'type'),
  snippet('Unload', 'hook', 'function', 'private void Unload()\n{\n\t${}\n}', 'type'),
]
/** Everything that goes anywhere, without a look at the text around it. */
export const WORDS: Word[] = [...SNIPPETS, ...[...CONTROL, ...KEYWORDS, ...CONSTANTS, ...TYPES].filter((x) => x.length > 1 && !SNIPPETS.some((y) => y.label === x)).map((label) => ({ label, type: 'keyword', boost: -1 }))]

/** To color code that isn't in an editor. */
export const csharpParser = language.parser
export const csharp = () => new LanguageSupport(language, [language.data.of({ autocomplete: completeFromList([...HOOKS, ...WORDS.filter((x) => x.label.length > 2 || x.place)]) }), indent, foldByIndent])
