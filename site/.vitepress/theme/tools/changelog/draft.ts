/** One release while it is being written, and the ways it goes in and out. */
export interface DraftChange {
  id: number
  type: number
  message: string
  /** Separated by commas */
  authors: string
  /** Whether the entry had an author list, so an entry without one stays without */
  hasAuthors: boolean
  /** Fields this page doesn't know, kept as they are */
  extra: Record<string, unknown>
}

export interface Draft {
  version: string
  date: string
  commitUrl: string
  changes: DraftChange[]
  extra: Record<string, unknown>
}

/** In the order the release notes page shows them. */
export const TYPES = [
  { id: 0, name: 'Added' },
  { id: 1, name: 'Updated' },
  { id: 3, name: 'Fixed' },
  { id: 2, name: 'Removed' },
  { id: 4, name: 'Other' },
]

export const emptyDraft = (): Draft => ({ version: '', date: '', commitUrl: '', changes: [], extra: {} })

let lastId = 0
export const newChange = (type: number): DraftChange => ({ id: ++lastId, type, message: '', authors: '', hasAuthors: true, extra: {} })

const authorsOf = (text: string) =>
  text
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value))

function readChange(value: unknown, fallbackType?: unknown): DraftChange {
  if (!isObject(value)) throw new Error('One of the changes isn’t an object with a Message.')
  const { Message, Type = fallbackType, Authors, _id, ...extra } = value
  if (!Number.isInteger(Number(Type))) throw new Error(`“${text(Message).slice(0, 60)}” has no Type between 0 and 4.`)
  return { id: ++lastId, type: Number(Type), message: text(Message), authors: Array.isArray(Authors) ? Authors.map(text).join(', ') : text(Authors), hasAuthors: Array.isArray(Authors), extra }
}

/** Puts a change behind the others of its type, without moving anything else. */
export function insert(changes: DraftChange[], change: DraftChange) {
  const last = changes.findLastIndex((x) => x.type === change.type)
  const next = changes.findIndex((x) => x.type > change.type)
  changes.splice(last >= 0 ? last + 1 : next >= 0 ? next : changes.length, 0, change)
}

/* ---------- The format of changelogs.json ---------- */

export function exportDraft(draft: Draft) {
  return JSON.stringify(
    {
      ...(draft.date.trim() && { Date: draft.date.trim() }),
      Version: draft.version.trim(),
      ...(draft.commitUrl.trim() && { CommitUrl: draft.commitUrl.trim() }),
      ...draft.extra,
      Changes: draft.changes
        .filter((change) => change.message.trim())
        .map((change) => {
          const authors = authorsOf(change.authors)
          return { Message: change.message.trim(), Type: change.type, ...((authors.length || change.hasAuthors) && { Authors: authors }), ...change.extra }
        }),
    },
    null,
    2
  )
}

function readRelease(value: unknown): Draft {
  if (!isObject(value) || !Array.isArray(value.Changes)) throw new Error('This isn’t a release. It needs a Version and a list called Changes.')
  const { Version, Date, CommitUrl, Changes, ...extra } = value
  return { version: text(Version), date: text(Date), commitUrl: text(CommitUrl), changes: (Changes as unknown[]).map((change) => readChange(change)), extra }
}

/** One release, or a whole changelogs.json. */
export function importReleases(json: string): Draft[] {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch (error) {
    throw new Error(`This isn’t valid JSON: ${error instanceof Error ? error.message : 'it can’t be read'}`)
  }
  const releases = (Array.isArray(value) ? value : [value]).map(readRelease)
  if (!releases.length) throw new Error('The list is empty.')
  return releases
}

/* ---------- Saved in the browser ----------
   The shape is from the old site: changes sit in sections by type. Drafts from there open here.
   A new section starts whenever the type changes, so the order survives. */

const KEY = 'docs-changelog-latest'
const UNREADABLE = `${KEY}:unreadable`
const OLD_DEFAULT_URL = 'https://github.com/CarbonCommunity/Carbon/commit/'

export function saveDraft(draft: Draft) {
  const sections: { Title: string; TypeId: number; Changes: unknown[] }[] = []
  for (const { type, message, authors, hasAuthors, extra } of draft.changes) {
    if (sections.at(-1)?.TypeId !== type) sections.push({ Title: TYPES.find((x) => x.id === type)?.name ?? 'Unknown', TypeId: type, Changes: [] })
    sections.at(-1)!.Changes.push({ ...extra, Message: message, Authors: hasAuthors || authors ? authorsOf(authors) : null })
  }
  localStorage.setItem(KEY, JSON.stringify({ ...draft.extra, Date: draft.date, Version: draft.version, CommitUrl: draft.commitUrl, Sections: sections }))
}

export function parseSaved(json: string): Draft {
  const value: unknown = JSON.parse(json)
  if (!isObject(value) || !Array.isArray(value.Sections)) throw new Error('Unknown shape')
  const { Version, Date, CommitUrl, Sections, _id, ...extra } = value
  const url = text(CommitUrl)
  return {
    version: text(Version),
    date: text(Date),
    commitUrl: url === OLD_DEFAULT_URL ? '' : url,
    changes: (Sections as unknown[]).flatMap((section) => (isObject(section) && Array.isArray(section.Changes) ? section.Changes.map((change) => readChange(change, section.TypeId)) : [])),
    extra,
  }
}

/** A draft that can't be read is put aside before the next save overwrites it. */
export function loadDraft(): { draft: Draft; unreadable: string | null } {
  const json = localStorage.getItem(KEY)
  if (json === null) return { draft: emptyDraft(), unreadable: null }
  try {
    return { draft: parseSaved(json), unreadable: null }
  } catch {
    localStorage.setItem(UNREADABLE, json)
    return { draft: emptyDraft(), unreadable: json }
  }
}

export function onSavedElsewhere(use: (draft: Draft) => void) {
  const listener = (event: StorageEvent) => {
    if (event.key !== KEY || event.newValue === null) return
    try {
      use(parseSaved(event.newValue))
    } catch {
      // Whatever wrote that isn't this page. Keep what is on screen.
    }
  }
  addEventListener('storage', listener)
  return () => removeEventListener('storage', listener)
}
