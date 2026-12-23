import type { Completion } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { insertLines } from './edits'

/** The hooks of the reference, to write into a plugin. */

const KEYWORDS: Record<string, string> = { Int32: 'int', UInt32: 'uint', Int64: 'long', UInt64: 'ulong', Int16: 'short', UInt16: 'ushort', Single: 'float', Double: 'double', Boolean: 'bool', String: 'string', Object: 'object', Byte: 'byte', Char: 'char' }
/** Plugins have a using for these most of the time. Others keep their namespace, so it compiles either way. */
const COMMON = /^(System\.Collections\.Generic|System|UnityEngine|Oxide\.Core\.Libraries\.Covalence|Oxide\.Core\.Plugins|Oxide\.Plugins)\.(?=[^.]+$)/

/** `System.Collections.Generic.List`1[ProtoBuf.MapNote]` as it gets written: `List<ProtoBuf.MapNote>`. */
export function typeOf(name: string): string {
  const [, outer, inner] = /^([^`]+)`\d+\[(.*)\]$/.exec(name) ?? []
  if (outer) return `${typeOf(outer)}<${inner.split(',').map((x) => typeOf(x.trim())).join(', ')}>`
  if (name.endsWith('[]')) return `${typeOf(name.slice(0, -2))}[]`
  const short = name.replaceAll('+', '.').replace(COMMON, '')
  return name.startsWith('System.') ? (KEYWORDS[short] ?? short) : short
}

/** The game's code has no name for some of them. */
const nameOf = (name: string, type: string, index: number) => (/^local\d+$/.test(name) ? `${type.replace(/<.*|\[]/g, '').replace(/^.*\./, '').replace(/^\w/, (x) => x.toLowerCase())}${index || ''}` : name)

const MODIFIERS = /^(?:(?:private|protected|public|internal|static|void|object|bool|int|float|string)\s+)*$/

/** Whether a method can start with the word that begins there. */
export const canStartMethod = (before: string) => MODIFIERS.test(before.trimStart())

async function load(): Promise<Completion[]> {
  const { default: hooks } = await import('../../../../../data/hooks.json')
  const seen = new Set<string>()
  return hooks
    .filter((x) => !seen.has(x.name) && seen.add(x.name))
    .map((hook): Completion => {
      const taken = new Set<string>()
      const parameters = hook.parameters.map((x, i) => {
        const type = typeOf(x.type)
        let name = nameOf(x.name, type, 0)
        if (taken.has(name)) name = nameOf(x.name, type, i + 1)
        taken.add(name)
        return `${type} ${name}`
      })
      const isAnswered = hook.returns !== 'void' || hook.behavior === 'Cancel'
      const type = isAnswered ? 'object' : 'void'
      return {
        label: hook.name,
        detail: `(${parameters.join(', ')})`,
        type: 'function',
        info: () => {
          const box = document.createElement('div')
          box.textContent = [hook.summary, hook.behavior === 'Cancel' ? 'Return something other than null to stop it.' : isAnswered ? `Return a ${typeOf(hook.returns)} to use that instead, or null to leave it.` : ''].filter(Boolean).join(' ')
          return box
        },
        apply: (view: EditorView, _: Completion, from: number, to: number) => {
          const line = view.state.doc.lineAt(from)
          const start = line.from + /^\s*/.exec(line.text)![0].length
          insertLines(view, start, to, [`private ${type} ${hook.name}(${parameters.join(', ')})`, '{', '\t', ...(isAnswered ? ['\treturn null;'] : []), '}'], 2)
        },
      }
    })
}

let loading: Promise<Completion[]> | null = null
export const hookSuggestions = () =>
  (loading ??= load().catch(() => {
    loading = null
    return []
  }))
