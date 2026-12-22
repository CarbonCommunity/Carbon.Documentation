export interface Token {
  text: string
  kind?: 'keyword' | 'type' | 'string' | 'number' | 'comment'
}

const KEYWORDS = new Set(
  'abstract async await base bool break byte case catch char class const continue decimal default delegate do double else enum event explicit extern false finally float for foreach get if implicit in int interface internal is long nameof namespace new null object operator out override params partial private protected public readonly record ref return sbyte sealed set short static string struct switch this throw true try typeof uint ulong unsafe ushort using var virtual void volatile where while'.split(' ')
)

const TOKENS = /(\/\/[^\n]*)|(\$?@?"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d[\d_.]*[a-zA-Z]*\b)|([A-Za-z_@][\w]*(?:\.[A-Za-z_]\w*)*)|(\s+|[^\w\s])/g

/** Names that could be a type: starting with a capital, qualified or not. */
export const signatureWords = (text: string) => [...text.matchAll(/[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g)].map((x) => x[0]).filter((x) => /(^|\.)[A-Z]/.test(x))

/** "Event<T1, T2>" and "Event<A, B>" are the same type, "Event" is another. */
export const typeKey = (name: string) => name.replace(/<([^<>]*)>/g, (_, list: string) => `\`${list.split(',').length}`)

/** Splits C# into colored pieces. Enough for signatures and short examples. */
export function tokenize(code: string): Token[] {
  return [...code.matchAll(TOKENS)].map((match) => {
    const [text, comment, string, number, word] = match
    if (comment) return { text, kind: 'comment' }
    if (string) return { text, kind: 'string' }
    if (number) return { text, kind: 'number' }
    if (word && KEYWORDS.has(word)) return { text, kind: 'keyword' }
    const isCall = code[match.index + text.length] === '('
    return { text, kind: word && !isCall && /(^|\.)[A-Z]/.test(word) ? 'type' : undefined }
  })
}
