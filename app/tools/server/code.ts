import type { Text } from '@codemirror/state'
import type { Reader, ServerConnection, Writer } from './types'

/** Help with writing C#. The server knows every assembly plugins can use, so it does the thinking. Only its owner gets answers. */

/** In the order of the server's Kinds. */
export const CODE_KINDS = ['other', 'namespace', 'class', 'struct', 'interface', 'enum', 'delegate', 'enum member', 'constant', 'field', 'property', 'event', 'method', 'local', 'parameter', 'type parameter'] as const
export type CodeKind = (typeof CODE_KINDS)[number]

export interface CodeProblem {
  from: number
  to: number
  isError: boolean
  id: string
  message: string
  /** A using for one of these solves it. */
  namespaces: string[]
}

export interface CodeSuggestion {
  label: string
  kind: CodeKind
  /** With the brackets. Empty for anything that isn't called. */
  parameters: string
  type: string
  overloads: number
  isObsolete: boolean
  /** Goes in at `insertFrom` in place of the label. */
  insert: string
}

export interface CodeSuggestions {
  from: number
  insertFrom: number
  /** There are more, so typing on can bring up others. */
  isCut: boolean
  /** Keywords fit here too. */
  isOpen: boolean
  /** In a class but not in a method, where a hook can go. */
  isInType: boolean
  items: CodeSuggestion[]
}

export interface CodeDescription {
  from: number
  to: number
  kind: CodeKind
  code: string
  summary: string
  /** Why not to use it anymore. Null for everything that isn't obsolete. */
  obsolete: string | null
  /** Empty for what is in the plugin itself. */
  assembly: string
  overloads: number
}

export interface CodeSignatures {
  /** Of the opening bracket. */
  from: number
  active: number
  activeParameter: number
  items: { before: string; parameters: string[]; after: string; summary: string }[]
}

export type CodeDefinition =
  | { kind: 'here'; at: number }
  /** Lines and columns count from 0. */
  | { kind: 'file'; path: string; line: number; column: number }
  | { kind: 'assembly'; name: string; assembly: string; code: string }

export interface CodeUses {
  name: string
  canRename: boolean
  /** `path` is empty for the file itself. Lines and columns count from 0. */
  items: { path: string; from: number; length: number; line: number; column: number; text: string }[]
}

const list = <T>(r: Reader, read: () => T): T[] => {
  const length = r.int32()
  if (length < 0 || length > r.remaining) throw new RangeError('The message has a list that can’t be right')
  return Array.from({ length }, read)
}
const kind = (r: Reader) => CODE_KINDS[r.int32()] ?? 'other'

const OK = 0
const NEEDS_TEXT = 1
const OUTDATED = 2
/** The first question makes the server read every assembly, and this may go through the relay. */
const TIMEOUT = 60_000
/** A server that has this answers at once when nothing needs working out. */
const PROBE_TIMEOUT = 8000

const encoder = new TextEncoder()
/** Never the same twice, also after the connection was gone for a while. */
let versions = Math.floor(Date.now() / 1000) % 1_000_000_000

/** Answers about one open file. Sends only what changed in it since the last question. */
export class CodeHelp {
  private sent: { path: string; doc: Text; text: string; version: number } | null = null
  private tickets = 0
  private readonly turns = new Map<string, number>()
  private readonly running = new Map<string, Promise<unknown>>()

  constructor(
    private readonly server: ServerConnection,
    private readonly path: () => string
  ) {}

  /** Whether this server has it. An older Carbon never answers. This is about a text it can't have, so it only says that. */
  isThere = () =>
    this.server.call(
      'CodeProblems',
      () => true,
      (w) => {
        w.string(this.path())
        for (const x of [0, 1, 1, 0, 0, 0]) w.int32(x)
        w.string('')
      },
      PROBE_TIMEOUT
    )

  /** Null when a newer question or text took its place. */
  private async ask<T>(name: string, doc: Text, read: (r: Reader) => T, position?: number): Promise<T | null> {
    const turn = (this.turns.get(name) ?? 0) + 1
    this.turns.set(name, turn)
    while (this.running.has(name)) {
      await this.running.get(name)!.catch(() => {})
      if (this.turns.get(name) !== turn) return null
    }
    const answer = this.exchange(name, doc, read, position)
    this.running.set(name, answer)
    try {
      return await answer
    } finally {
      this.running.delete(name)
    }
  }

  private async exchange<T>(name: string, doc: Text, read: (r: Reader) => T, position?: number): Promise<T | null> {
    for (let isRetry = false; ; isRetry = true) {
      const ticket = ++this.tickets
      const answer = await this.server.call(
        name,
        (r) => {
          const isMine = r.int32() === ticket
          const status = r.int32()
          const problem = r.string()
          return { status: isMine ? status : OUTDATED, problem, value: isMine && status === OK ? read(r) : null }
        },
        (w) => {
          this.writeText(w, ticket, doc)
          if (position !== undefined) w.int32(position)
        },
        TIMEOUT
      )
      if (answer.status === OK) return answer.value
      if (answer.status === OUTDATED) return null
      // It started again, or forgot the text because others came after it.
      this.sent = null
      if (answer.status !== NEEDS_TEXT || isRetry) throw new Error(answer.problem || 'The server lost track of the text')
    }
  }

  private writeText(w: Writer, ticket: number, doc: Text) {
    const path = this.path()
    const known = this.sent?.path === path ? this.sent : null
    const version = known?.doc === doc ? known.version : ++versions
    const text = known?.doc === doc ? known.text : doc.toString()

    let from = 0
    let end = 0
    if (known) {
      const max = Math.min(known.text.length, text.length)
      while (from < max && known.text.charCodeAt(from) === text.charCodeAt(from)) from++
      while (end < max - from && known.text.charCodeAt(known.text.length - 1 - end) === text.charCodeAt(text.length - 1 - end)) end++
      // Half of an emoji can't be sent.
      if (from > 0 && /[\uD800-\uDBFF]/.test(text[from - 1])) from--
      if (end > 0 && /[\uDC00-\uDFFF]/.test(text[text.length - end])) end--
    }
    const insert = text.slice(from, text.length - end)
    w.string(path)
    w.int32(ticket)
    w.int32(known?.version ?? 0)
    w.int32(version)
    w.int32(from)
    w.int32((known?.text.length ?? 0) - end)
    w.int32(encoder.encode(insert).length)
    w.string(insert)
    this.sent = { path, doc, text, version }
  }

  problems = (doc: Text) =>
    this.ask('CodeProblems', doc, (r) => list(r, (): CodeProblem => ({ from: r.int32(), to: r.int32(), isError: r.bool(), id: r.string(), message: r.string(), namespaces: list(r, () => r.string()) })))

  suggestions = (doc: Text, position: number) =>
    this.ask(
      'CodeSuggestions',
      doc,
      (r): CodeSuggestions => ({
        from: r.int32(),
        insertFrom: r.int32(),
        isCut: r.bool(),
        isOpen: r.bool(),
        isInType: r.bool(),
        items: list(r, () => ({ label: r.string(), kind: kind(r), parameters: r.string(), type: r.string(), overloads: r.int32(), isObsolete: r.bool(), insert: r.string() })),
      }),
      position
    )

  description = (doc: Text, position: number) =>
    this.ask(
      'CodeDescription',
      doc,
      (r): CodeDescription | null => {
        if (!r.bool()) return null
        const [from, to, what, code, summary, isObsolete, reason] = [r.int32(), r.int32(), kind(r), r.string(), r.string(), r.bool(), r.string()]
        return { from, to, kind: what, code, summary, obsolete: isObsolete ? reason : null, assembly: r.string(), overloads: r.int32() }
      },
      position
    )

  signatures = (doc: Text, position: number) =>
    this.ask(
      'CodeSignatures',
      doc,
      (r): CodeSignatures | null =>
        r.bool()
          ? {
              from: r.int32(),
              active: r.int32(),
              activeParameter: r.int32(),
              items: list(r, () => ({ before: r.string(), parameters: list(r, () => r.string()), after: r.string(), summary: r.string() })),
            }
          : null,
      position
    )

  definition = (doc: Text, position: number) =>
    this.ask(
      'CodeDefinition',
      doc,
      (r): CodeDefinition | null => {
        switch (r.int32()) {
          case 1:
            return { kind: 'here', at: r.int32() }
          case 2:
            return { kind: 'file', path: r.string(), line: r.int32(), column: r.int32() }
          case 3:
            return { kind: 'assembly', name: r.string(), assembly: r.string(), code: r.string() }
          default:
            return null
        }
      },
      position
    )

  uses = (doc: Text, position: number) =>
    this.ask(
      'CodeReferences',
      doc,
      (r): CodeUses | null =>
        r.bool()
          ? {
              name: r.string(),
              canRename: r.bool(),
              items: list(r, () => ({ path: r.string(), from: r.int32(), length: r.int32(), line: r.int32(), column: r.int32(), text: r.string() })),
            }
          : null,
      position
    )

  /** Lines, from 0. */
  unusedUsings = (doc: Text) => this.ask('CodeUnusedUsings', doc, (r) => list(r, () => r.int32()))
}
