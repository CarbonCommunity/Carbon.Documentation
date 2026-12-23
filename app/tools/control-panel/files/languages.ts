import { ensureSyntaxTree, LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language'
import { Tag } from '@lezer/highlight'

export const logTags = { time: Tag.define(), info: Tag.define(), warning: Tag.define(), error: Tag.define(), source: Tag.define() }

export interface FileLanguage {
  id: string
  label: string
  /** Endings, or whole names. */
  files: string[]
  load: () => Promise<LanguageSupport | null>
}

/** What Rust runs from its cfg folder: a command, then its values. */
const CONSOLE: StreamParser<{ isValue: boolean }> = {
  name: 'console',
  startState: () => ({ isValue: false }),
  token(stream, state) {
    if (stream.sol()) state.isValue = false
    if (stream.eatSpace()) return null
    if (stream.match(/^(\/\/|#).*/)) return 'comment'
    if (stream.match(/^"([^"\\]|\\.)*"?/)) return 'string'
    if (stream.eat(';')) {
      state.isValue = false
      return 'punctuation'
    }
    if (!state.isValue) {
      if (stream.match(/^[\w+-]+(?=\.)/)) return 'namespace'
      if (stream.eat('.')) return 'punctuation'
      if (stream.match(/^[\w-]+/)) {
        state.isValue = true
        return 'propertyName'
      }
    }
    if (stream.match(/^(true|false)\b/i)) return 'bool'
    if (stream.match(/^-?\d+(\.\d+)?\b/)) return 'number'
    if (!stream.match(/^[^\s;"]+/)) stream.next()
    return null
  },
  languageData: { commentTokens: { line: '//' }, closeBrackets: { brackets: ['"'] } },
}

const LOG: StreamParser<unknown> = {
  name: 'log',
  token(stream) {
    if (stream.sol()) {
      if (stream.match(/^\s*(at\s|\(at|-->|--- End of).*/)) return 'time'
      if (stream.match(/^\[?(\d{4}[-./]\d\d[-./]\d\d[ T])?\d\d:\d\d(:\d\d)?([.,]\d+)?Z?\]?/)) return 'time'
    }
    if (stream.eatSpace()) return null
    if (stream.match(/^\[?\b(ERRO?R?|EXCEPTION|FATAL|FAIL(ED)?)\b\]?/i) || stream.match(/^\w+Exception\b/)) return 'error'
    if (stream.match(/^\[?\bWARN(ING)?\b\]?/i)) return 'warning'
    if (stream.match(/^\[(INFO|NOTI|NOTICE|LOG|DEBUG|DBUG|TRACE)\]/i)) return 'info'
    if (stream.match(/^\[[\p{L}][^\][]*\]/u)) return 'source'
    if (stream.match(/^"[^"]*"/) || stream.match(/^'[^']*'(?!\w)/)) return 'string'
    if (stream.match(/^(https?:\/\/[^\s"')\]]+)/)) return 'url'
    if (stream.match(/^-?\d[\d.,:]*(ms|s|MB|KB|GB|%|m)?\b/)) return 'number'
    if (!stream.match(/^[\p{L}\p{N}_]+/u)) stream.next()
    return null
  },
  tokenTable: logTags,
}

const stream = async <T>(parser: StreamParser<T>) => new LanguageSupport(StreamLanguage.define(parser), [(await import('./folding')).foldByIndent])

async function json() {
  const [{ json }, { linter }] = await Promise.all([import('@codemirror/lang-json'), import('@codemirror/lint')])
  const { language, support } = json()
  // The browser's own message doesn't always say where it is, but the tree does. Only the first one: the others follow from it.
  const check = linter(({ state }) => {
    // On a large file it would hold up typing.
    if (state.doc.length > 1024 * 1024) return []
    const tree = ensureSyntaxTree(state, state.doc.length, 1000)
    if (!tree || !state.doc.toString().trim()) return []
    let at = -1
    tree.iterate({ enter: (node) => (at < 0 && node.type.isError && (at = node.from), at < 0) })
    if (at < 0) return []
    const { from, to } = state.doc.lineAt(at)
    const start = Math.max(from, Math.min(at, to - 1))
    return [{ from: start, to: Math.min(to, start + 1), severity: 'error', message: 'This isn’t valid JSON from here on' }]
  })
  return new LanguageSupport(language, [support, check])
}

export const LANGUAGES: FileLanguage[] = [
  { id: 'csharp', label: 'C#', files: ['.cs', '.csx'], load: async () => (await import('./csharp')).csharp() },
  { id: 'json', label: 'JSON', files: ['.json', '.jsonc', '.webmanifest'], load: json },
  { id: 'console', label: 'Server config', files: ['.cfg'], load: () => stream(CONSOLE) },
  { id: 'log', label: 'Log', files: ['.log'], load: () => stream(LOG) },
  { id: 'yaml', label: 'YAML', files: ['.yml', '.yaml'], load: async () => (await import('@codemirror/lang-yaml')).yaml() },
  { id: 'xml', label: 'XML', files: ['.xml', '.config', '.csproj', '.props', '.targets', '.opj', '.svg'], load: async () => (await import('@codemirror/lang-xml')).xml() },
  { id: 'html', label: 'HTML', files: ['.html', '.htm'], load: async () => (await import('@codemirror/lang-html')).html() },
  { id: 'css', label: 'CSS', files: ['.css'], load: async () => (await import('@codemirror/lang-css')).css() },
  { id: 'javascript', label: 'JavaScript', files: ['.js', '.mjs', '.cjs', '.ts'], load: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true }) },
  { id: 'markdown', label: 'Markdown', files: ['.md', '.markdown'], load: async () => (await import('@codemirror/lang-markdown')).markdown() },
  { id: 'shell', label: 'Shell', files: ['.sh', '.bash', '.env', '.service'], load: async () => stream((await import('@codemirror/legacy-modes/mode/shell')).shell) },
  { id: 'powershell', label: 'PowerShell', files: ['.ps1', '.psm1'], load: async () => stream((await import('@codemirror/legacy-modes/mode/powershell')).powerShell) },
  { id: 'ini', label: 'INI', files: ['.ini', '.properties', '.conf', '.editorconfig'], load: async () => stream((await import('@codemirror/legacy-modes/mode/properties')).properties) },
  { id: 'toml', label: 'TOML', files: ['.toml'], load: async () => stream((await import('@codemirror/legacy-modes/mode/toml')).toml) },
  { id: 'sql', label: 'SQL', files: ['.sql'], load: async () => stream((await import('@codemirror/legacy-modes/mode/sql')).standardSQL) },
  { id: 'lua', label: 'Lua', files: ['.lua'], load: async () => stream((await import('@codemirror/legacy-modes/mode/lua')).lua) },
  { id: 'text', label: 'Plain text', files: [], load: async () => null },
]

/** Rust and Unity write logs with all kinds of names. */
const LOOKS_LIKE_LOG = /(^|[._-])(log|output_log|errors?)([._-].*)?\.txt$/i

export function languageOf(name: string) {
  const lower = name.toLowerCase()
  if (LOOKS_LIKE_LOG.test(lower)) return 'log'
  return LANGUAGES.find((x) => x.files.some((y) => lower.endsWith(y)))?.id ?? 'text'
}
