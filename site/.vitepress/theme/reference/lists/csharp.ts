const KEYWORDS: Record<string, string> = {
  'System.Boolean': 'bool',
  'System.Byte': 'byte',
  'System.Char': 'char',
  'System.Decimal': 'decimal',
  'System.Double': 'double',
  'System.Int16': 'short',
  'System.Int32': 'int',
  'System.Int64': 'long',
  'System.Object': 'object',
  'System.SByte': 'sbyte',
  'System.Single': 'float',
  'System.String': 'string',
  'System.UInt16': 'ushort',
  'System.UInt32': 'uint',
  'System.UInt64': 'ulong',
  'System.Void': 'void',
}

/** Splits at the commas that aren't inside brackets. */
function splitArguments(text: string) {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if ('[<'.includes(text[i])) depth++
    else if (']>'.includes(text[i])) depth--
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  return [...parts, text.slice(start)].map((part) => part.trim())
}

/** "System.Collections.Generic.List`1[A+B]" is how .NET names what C# writes as "System.Collections.Generic.List<A.B>". */
export function csharpType(name: string): string {
  if (name.endsWith('[]')) return `${csharpType(name.slice(0, -2))}[]`

  const generic = /^(.+?)(?:`\d+\[(.+)\]|<(.+)>)$/.exec(name)
  if (generic) {
    const types = splitArguments(generic[2] ?? generic[3]).map(csharpType)
    return generic[1] === 'System.ValueTuple' ? `(${types.join(', ')})` : `${csharpType(generic[1])}<${types.join(', ')}>`
  }

  return KEYWORDS[name] ?? name.replaceAll('+', '.')
}

/** The method a hook is called from. Lambdas and async methods show as the method they were written in. */
export const csharpMethod = (name: string) =>
  name
    .replace(/[/.+]<(\w+)>[\w|]+(\.MoveNext)?$/, '.$1')
    .replace(/`\d+/g, '')
    .replace(/[/+]/g, '.')

export interface Token {
  text: string
  kind?: 'comment' | 'string' | 'keyword' | 'name'
}

const TOKENS =
  /(?<comment>\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(?<string>\$?@?"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+')|(?<keyword>\b(?:abstract|as|async|await|base|bool|break|byte|case|catch|char|const|continue|default|do|double|else|enum|false|finally|float|for|foreach|goto|if|in|int|internal|is|lock|long|new|null|object|out|override|params|private|protected|public|readonly|ref|return|short|static|string|struct|switch|this|throw|true|try|typeof|uint|ulong|ushort|using|var|virtual|void|while|yield)\b)|(?<name>\b[A-Za-z_]\w*(?=\s*\())/g

export function tokenize(code: string): Token[] {
  const tokens: Token[] = []
  let end = 0
  for (const match of code.matchAll(TOKENS)) {
    if (match.index > end) tokens.push({ text: code.slice(end, match.index) })
    const kind = Object.entries(match.groups!).find(([, text]) => text !== undefined)![0] as Token['kind']
    tokens.push({ text: match[0], kind })
    end = match.index + match[0].length
  }
  if (end < code.length) tokens.push({ text: code.slice(end) })
  return tokens
}
