import type { EditorState, Text, TransactionSpec } from '@codemirror/state'
import type { EditorView, ViewUpdate } from '@codemirror/view'
import { markRaw, reactive, ref, shallowReactive, shallowRef, watch } from 'vue'
import { ChangedOnServer, createFile, deleteFile, fileState, listFiles, moveFile, readFile, saveFile, type FileEntry, type FileFacts, type FilePlace, type FilePlaceKind } from '../../server/files'
import type { ServerEntry } from '../../server/servers'
import { messageOf, toast } from '../toasts'
import type { Session } from '../session'
import { LANGUAGES, languageOf } from './languages'

/** The editor is large, so it only loads with the first file. */
const loadEditor = () => import('./editor')

export type LineEnd = '\n' | '\r\n'

export interface Folder {
  /** Null until it has loaded once. */
  entries: FileEntry[] | null
  isCut: boolean
  problem: string
}

export interface OpenFile {
  path: string
  name: string
  status: 'loading' | 'ready' | 'failed'
  problem: string
  facts: FileFacts
  version: string
  encoding: string
  isCut: boolean
  canSave: boolean
  lineEnd: LineEnd
  savedLineEnd: LineEnd
  language: string
  isDirty: boolean
  isSaving: boolean
  /** Someone else changed it while there are changes here. */
  isStale: boolean
  /** Where the cursor is. */
  cursor: { line: number; column: number; selected: number; lines: number }
  state: EditorState | null
  /** While it is on screen. */
  view: EditorView | null
  scroll: ReturnType<EditorView['scrollSnapshot']> | null
  /** Where to go once it is on screen. Counts from 0. */
  target: { line: number; column: number } | null
  /** What the server found while typing. Null without its help. */
  found: { errors: number; warnings: number } | null
  /** Whether the server helps with the code in it. Empty for files without code it knows. */
  help: 'loading' | 'ready' | 'missing' | 'failed' | ''
}

export const nameOfPath = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const folderOfPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

export const isInside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)

const WRAP_KEY = 'panel-files-wrap'
export const isWrapping = ref(typeof localStorage !== 'undefined' && localStorage.getItem(WRAP_KEY) === '1')
watch(isWrapping, (isOn) => localStorage.setItem(WRAP_KEY, isOn ? '1' : '0'))

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const isFolder = (entry: FileEntry) => entry.kind === 'folder'
const isWhole = (path: string) => /^(\/|[a-z]:\/)/i.test(path)
/** Where they are unless the server says something else. Older ones don't. */
const USUAL_PLACES: FilePlace[] = [{ kind: 'carbon', path: 'carbon', isStart: false }, ...(['plugins', 'configs', 'data', 'logs'] as const).map((kind) => ({ kind, path: `carbon/${kind}`, isStart: false }))]
const NO_FACTS: FileFacts = { size: 0, modified: 0 }

/** The smallest change that makes one text out of the other, so the cursor and folds stay where they are. */
function changeBetween(before: string, after: string) {
  const max = Math.min(before.length, after.length)
  let start = 0
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let end = 0
  while (end < max - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end++
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) }
}

/** What is open on one server. Stays when the section or the connection goes away, so no change gets lost. */
export class FileStore {
  readonly folders = reactive(new Map<string, Folder>())
  readonly expanded = reactive(new Set<string>())
  readonly files = shallowReactive<OpenFile[]>([])
  private readonly places = shallowRef(USUAL_PLACES)
  session!: Session

  get link() {
    return this.session.link
  }
  /** Some accounts may only read. */
  get mayEdit() {
    return this.session.can('files_edit')
  }

  // ---------- Folders ----------

  /** Where one of Carbon's folders is, as far as it is known by now. */
  placeOf(kind: FilePlaceKind) {
    return this.places.value.find((x) => x.kind === kind)?.path
  }
  /** Asks the server first if it hasn't said yet. */
  async findPlace(kind: FilePlaceKind) {
    if (!this.folders.get('')?.entries) await this.loadFolder('')
    const problem = this.folders.get('')?.problem
    if (problem) throw new Error(problem)
    return this.placeOf(kind)
  }
  /** Carbon's folders that aren't in the server's. */
  get starts() {
    return [...new Set(this.places.value.filter((x) => x.isStart).map((x) => x.path))]
  }
  isStart = (path: string) => this.starts.includes(path)

  /** The folders on the way to it, the outermost first. */
  parentsOf(path: string) {
    const start = this.starts.filter((x) => isInside(path, x)).sort((a, b) => b.length - a.length)[0]
    if (start === undefined && isWhole(path)) return []
    if (path === start) return []
    const names = path.slice(start === undefined ? 0 : start.length + 1).split('/').slice(0, -1)
    const parents = names.map((_, i) => [...(start === undefined ? [] : [start]), ...names.slice(0, i + 1)].join('/'))
    return start === undefined ? parents : [start, ...parents]
  }

  /** Unfolds everything around it. */
  private async unfoldTo(path: string) {
    // Only the server knows where a whole path starts.
    if (isWhole(path) && !this.folders.get('')?.entries) await this.loadFolder('')
    for (const parent of this.parentsOf(path)) this.toggle(parent, true)
  }

  async loadFolder(path: string) {
    if (!this.folders.has(path)) this.folders.set(path, { entries: null, isCut: false, problem: '' })
    try {
      const { entries, isCut, places } = await listFiles(this.link, path)
      entries.sort((a, b) => Number(isFolder(b)) - Number(isFolder(a)) || order.compare(a.name, b.name))
      if (!path) this.places.value = places ?? USUAL_PLACES
      this.folders.set(path, { entries: markRaw(entries), isCut, problem: '' })
    } catch (error) {
      if (path && this.folders.get(path)?.entries && this.link.state.value.status === 'online') this.expanded.delete(path)
      this.folders.set(path, { entries: null, isCut: false, problem: messageOf(error) })
    }
  }

  /** Everything that is unfolded. */
  async refreshFolders() {
    if (this.link.state.value.status !== 'online') return
    await this.loadFolder('')
    const paths = [...this.expanded].filter((x) => this.parentsOf(x).every((y) => this.expanded.has(y)))
    for (const path of paths) {
      if (this.link.state.value.status !== 'online') return
      await this.loadFolder(path)
    }
  }

  toggle(path: string, isOpen = !this.expanded.has(path)) {
    if (!isOpen) this.expanded.delete(path)
    else {
      this.expanded.add(path)
      if (!this.folders.get(path)?.entries) void this.loadFolder(path)
    }
  }

  // ---------- Making, moving and deleting ----------

  async create(folder: string, name: string, isFolder: boolean) {
    const path = await createFile(this.link, folder, name, isFolder)
    if (isFolder) this.expanded.add(path)
    await Promise.all([this.loadFolder(folder), isFolder && this.loadFolder(path)])
    return path
  }

  /** What is open or unfolded there goes along, with everything that isn't saved. */
  async move(from: string, folder: string, name: string) {
    const to = await moveFile(this.link, from, folder, name)
    if (to === from) return to
    const pathNow = (path: string) => to + path.slice(from.length)
    for (const path of [...this.expanded].filter((x) => isInside(x, from))) {
      this.expanded.delete(path)
      this.expanded.add(pathNow(path))
    }
    for (const path of [...this.folders.keys()].filter((x) => isInside(x, from))) this.folders.delete(path)
    for (const file of this.files.filter((x) => isInside(x.path, from))) {
      const before = languageOf(file.name)
      file.path = pathNow(file.path)
      file.name = nameOfPath(file.path)
      if (languageOf(file.name) !== before) void this.setLanguage(file, languageOf(file.name))
    }
    await Promise.all([...new Set([folderOfPath(from), folder])].map((x) => this.loadFolder(x)))
    void this.refreshFolders()
    return to
  }

  async remove(path: string) {
    await deleteFile(this.link, path)
    for (const file of this.files.filter((x) => isInside(x.path, path))) this.close(file)
    for (const list of [this.expanded, this.folders]) for (const x of [...list.keys()]) if (isInside(x, path)) list.delete(x)
    await this.loadFolder(folderOfPath(path))
  }

  // ---------- Files ----------

  find = (path: string) => this.files.find((x) => x.path === path)

  open(path: string) {
    void this.unfoldTo(path)
    const known = this.find(path)
    if (known) {
      if (known.status === 'failed') void this.load(known)
      return known
    }
    const name = nameOfPath(path)
    const file: OpenFile = shallowReactive({
      path,
      name,
      status: 'loading',
      problem: '',
      facts: NO_FACTS,
      version: '',
      encoding: '',
      isCut: false,
      canSave: false,
      lineEnd: '\n',
      savedLineEnd: '\n',
      language: languageOf(name),
      isDirty: false,
      isSaving: false,
      isStale: false,
      cursor: { line: 1, column: 1, selected: 0, lines: 1 },
      state: null,
      view: null,
      scroll: null,
      target: null,
      found: null,
      help: '',
    })
    this.files.push(file)
    void this.load(file)
    return file
  }

  close(file: OpenFile) {
    const index = this.files.indexOf(file)
    if (index >= 0) this.files.splice(index, 1)
  }

  async load(file: OpenFile) {
    file.status = 'loading'
    file.problem = ''
    try {
      const [editor, language, loaded] = await Promise.all([loadEditor(), LANGUAGES.find((x) => x.id === file.language)!.load(), readFile(this.link, file.path)])
      this.take(file, loaded)
      file.state = markRaw(
        editor.createState({
          text: loaded.text,
          language: language ?? [],
          canEdit: loaded.canSave && this.mayEdit,
          isWrapping: isWrapping.value,
          onSave: () => void this.save(file),
          onUpdate: (update) => this.follow(file, update),
        })
      )
      file.cursor = { line: 1, column: 1, selected: 0, lines: file.state.doc.lines }
      file.status = 'ready'
    } catch (error) {
      file.problem = messageOf(error)
      file.status = 'failed'
    }
  }

  private take(file: OpenFile, { text, size, modified, version, encoding, isCut, canSave }: Awaited<ReturnType<typeof readFile>>) {
    Object.assign(file, { facts: { size, modified }, version, encoding, isCut, canSave, isStale: false })
    const windows = text.match(/\r\n/g)?.length ?? 0
    const all = text.match(/\r\n|\n/g)?.length ?? 0
    file.lineEnd = file.savedLineEnd = windows * 2 > all ? '\r\n' : '\n'
  }

  private follow(file: OpenFile, { state, docChanged, selectionSet }: ViewUpdate) {
    file.state = markRaw(state)
    if (docChanged || selectionSet) {
      const { main, ranges } = state.selection
      const line = state.doc.lineAt(main.head)
      file.cursor = { line: line.number, column: main.head - line.from + 1, selected: ranges.reduce((sum, x) => sum + x.to - x.from, 0), lines: state.doc.lines }
    }
    if (docChanged) void this.checkDirty(file)
  }

  private async checkDirty(file: OpenFile) {
    const { savedText } = await loadEditor()
    if (file.state) file.isDirty = file.canSave && (file.lineEnd !== file.savedLineEnd || !file.state.doc.eq(file.state.field(savedText)))
  }

  /** Also works on a file in another tab. */
  private async change(file: OpenFile, spec: TransactionSpec) {
    if (file.view) file.view.dispatch(spec)
    else if (file.state) file.state = markRaw(file.state.update(spec).state)
    await this.checkDirty(file)
  }

  /** The colors, also of a file in another tab. */
  private async setLanguage(file: OpenFile, id: string) {
    file.language = id
    const [{ languagePart }, language] = await Promise.all([loadEditor(), LANGUAGES.find((x) => x.id === id)!.load()])
    if (file.language === id) await this.change(file, { effects: languagePart.reconfigure(language ?? []) })
  }

  /** The owner can give or take the right to change files while some are open. What was typed stays. */
  async refreshEditing() {
    const { editing } = await loadEditor()
    for (const file of this.files) await this.change(file, { effects: editing(file.canSave && this.mayEdit) })
  }

  setLineEnd(file: OpenFile, lineEnd: LineEnd) {
    file.lineEnd = lineEnd
    void this.checkDirty(file)
  }

  /** Goes back to what is on the server. Undo brings the changes back. */
  async revert(file: OpenFile) {
    if (!file.state) return
    const { savedText } = await loadEditor()
    file.lineEnd = file.savedLineEnd
    await this.change(file, { changes: changeBetween(file.state.doc.toString(), file.state.field(savedText).toString()) })
  }

  /** Loads it again and shows what is there now. Only for files without changes, or to give those up. */
  async reload(file: OpenFile) {
    try {
      const loaded = await readFile(this.link, file.path)
      const { setSaved } = await loadEditor()
      if (!file.state) return
      // Turned into something else, with another encoding or size: that needs another editor.
      if (loaded.canSave !== file.canSave) return await this.load(file)
      this.take(file, loaded)
      const text = file.state.toText(loaded.text)
      const scroller = file.view?.scrollDOM
      const isAtEnd = !!scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40 && scroller.scrollTop > 0
      await this.change(file, { changes: changeBetween(file.state.doc.toString(), text.toString()), effects: setSaved.of(text) })
      if (isAtEnd) requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight))
    } catch (error) {
      toast('bad', `Couldn’t load ${file.name} again. ${messageOf(error)}`)
    }
  }

  /** Notices what others write. A file without changes here follows along, which is how logs keep going. */
  async check(file: OpenFile) {
    if (file.status !== 'ready' || file.isSaving || file.isStale) return
    const known = file.facts
    const facts = await fileState(this.link, file.path)
    if (file.isSaving || file.facts !== known || (facts.size === known.size && facts.modified === known.modified)) return
    if (!file.isDirty) return this.reload(file)
    const { version } = await readFile(this.link, file.path)
    if (file.isSaving || file.facts !== known) return
    if (version === file.version) file.facts = facts
    else file.isStale = true
  }

  /** The text that is on the server right now, to compare with. */
  readServer = async (file: OpenFile) => (await readFile(this.link, file.path)).text

  /** `isForced` replaces what someone else wrote. */
  async save(file: OpenFile, isForced = false) {
    if (!file.state || !file.canSave || !this.mayEdit || file.isSaving || (!file.isDirty && !isForced)) return
    if (file.isStale && !isForced) return void toast('bad', `${file.name} changed on the server. Choose above the text which one to keep.`)
    file.isSaving = true
    const { state, lineEnd } = file
    const doc: Text = state.doc
    try {
      const { setSaved } = await loadEditor()
      const { version, size, modified } = await saveFile(this.link, file.path, doc.toString().replaceAll('\n', lineEnd), isForced ? null : file.version)
      Object.assign(file, { version, facts: { size, modified }, savedLineEnd: lineEnd, isStale: false })
      await this.change(file, { effects: setSaved.of(doc) })
      toast('good', `Saved ${file.name}`)
    } catch (error) {
      if (error instanceof ChangedOnServer) file.isStale = true
      else toast('bad', `${file.name} isn’t saved. ${messageOf(error)}`)
    } finally {
      file.isSaving = false
    }
  }
}

const stores = new Map<unknown, FileStore>()

/** One for each saved server. The demo starts over with its connection. */
export function storeOf(entry: ServerEntry, session: Session) {
  const { link } = session
  const key = entry.isDemo ? link : entry.key
  if (entry.isDemo) for (const [other, store] of stores) if (store.link.kind === 'demo' && other !== key) stores.delete(other)
  let store = stores.get(key)
  if (!store) stores.set(key, (store = new FileStore()))
  store.session = session
  return store
}

/** Whether a file of any server is changed and not saved. */
export const hasUnsavedFiles = () => [...stores.values()].some((store) => store.files.some((x) => x.isDirty))

if (typeof window !== 'undefined') {
  addEventListener('beforeunload', (event) => {
    if (hasUnsavedFiles()) event.preventDefault()
  })
}
