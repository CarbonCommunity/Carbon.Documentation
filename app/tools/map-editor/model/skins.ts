import { computed, ref, shallowReactive, shallowRef } from 'vue'
import type { AssetClient } from '../../rust-files/client'
import { loadHandle, storeHandle, supportsDirectoryPicker } from '../../rust-files/folder'
import { isWindows, needsPlainPicker, setPlainPicker } from '../../rust-files/plain-picker'
import { filesOf, readSkinList, type Skin, withSkin } from '../../rust-files/skin'
import { desktopApp } from './desktop'
import type { LogicItem } from './logic'

/** Rust's number at Steam, which its skins are in a folder of. */
const RUST = '252490'
const LIST = 'manifest.txt'
/** Where that folder is, from any of the folders around it. */
const WAYS = [[RUST], ['content', RUST], ['workshop', 'content', RUST], ['steamapps', 'workshop', 'content', RUST]]

/** A file of a skin, null when it isn't there. */
type Read = (id: string, file: string) => Promise<Blob | null>

/** The kinds of the file system's API that browsers have but TypeScript doesn't. */
interface Handle extends FileSystemDirectoryHandle {
  queryPermission?(what: { mode: 'read' }): Promise<PermissionState>
  requestPermission?(what: { mode: 'read' }): Promise<PermissionState>
}

const isMissing = (ex: unknown) => ex instanceof DOMException && (ex.name === 'NotFoundError' || ex.name === 'TypeMismatchError')

function fromFolder(folder: Handle): Read {
  return async (id, file) => {
    try {
      return await (await (await folder.getDirectoryHandle(id)).getFileHandle(file)).getFile()
    } catch (ex) {
      if (isMissing(ex)) return null
      throw ex
    }
  }
}

/** Null when these are of something else. */
function fromFiles(files: Iterable<File>): Read | null {
  const byPath = new Map<string, File>()
  for (const file of files) {
    const [id, name] = file.webkitRelativePath.split('/').slice(-2)
    if (/^\d+$/.test(id) && name) byPath.set(`${id}/${name}`, file)
  }
  return [...byPath.keys()].some((x) => x.endsWith(`/${LIST}`)) ? async (id, file) => byPath.get(`${id}/${file}`) ?? null : null
}

/** The app finds Steam's folders by itself. */
const fromApp: Read = async (id, file) => {
  const response = await fetch(`/skins/${id}/${file}`)
  return response.ok ? response.blob() : null
}

async function skinsIn(picked: Handle): Promise<Handle | null> {
  if (picked.name === RUST) return picked
  for (const way of WAYS) {
    try {
      let folder: FileSystemDirectoryHandle = picked
      for (const name of way) folder = await folder.getDirectoryHandle(name)
      return folder
    } catch (ex) {
      if (!isMissing(ex)) throw ex
    }
  }
  return null
}

/** The skins of what is placed, out of Steam's folder on this computer. */
export class Skins {
  private readonly read = shallowRef<Read | null>(null)
  /** The folder from last time, which the browser wants a click for. */
  readonly kept = shallowRef<Handle | null>(null)
  readonly isOpen = computed(() => !!this.read.value)
  readonly problem = ref('')
  /** The browser's own picker closed without a folder, as it does for anything in Program Files. */
  readonly isRefused = ref(false)
  /** Whether to pick with an <input>, which can open Program Files but not be remembered. */
  readonly isPlain = ref(!supportsDirectoryPicker || (needsPlainPicker('skins') ?? needsPlainPicker('folder') ?? isWindows()))

  /** Every skin that was looked for. Null isn't on this computer. */
  readonly known = shallowReactive(new Map<string, Skin | null>())
  /** Skins on their way onto the map, and how many things each waits for. */
  readonly loading = shallowReactive(new Map<string, number>())
  private readonly asked = new Set<string>()
  /** The skin of each object that has one. */
  private readonly worn = new Map<number, string>()
  private client: AssetClient | null = null
  /** Set by the view: these look different now. */
  onChange: (keys: number[]) => unknown = () => {}

  constructor() {
    void this.wake()
  }

  private async wake() {
    if (typeof window === 'undefined') return
    if (desktopApp() && (await fetch('/skins/').catch(() => null))?.ok) return this.open(fromApp)
    const handle = supportsDirectoryPicker ? ((await loadHandle('skins')) as Handle | null) : null
    if (!handle || this.read.value) return
    if ((await handle.queryPermission?.({ mode: 'read' })) === 'granted') this.open(fromFolder(handle))
    else this.kept.value = handle
  }

  private open(read: Read) {
    this.read.value = read
    this.kept.value = null
    this.problem.value = ''
    this.isRefused.value = false
    const missing = [...this.known].flatMap(([id, skin]) => (skin ? [] : [id]))
    for (const id of missing) {
      this.known.delete(id)
      this.asked.delete(id)
    }
    for (const id of new Set(this.worn.values())) void this.look(id)
  }

  async pick() {
    this.problem.value = ''
    this.isRefused.value = false
    try {
      const picked: Handle = await (window as any).showDirectoryPicker({ id: 'rust-skins', mode: 'read' })
      const folder = await skinsIn(picked)
      if (!folder) return this.fail(picked.name)
      await storeHandle(folder, 'skins')
      setPlainPicker('skins', (this.isPlain.value = false))
      this.open(fromFolder(folder))
    } catch (ex) {
      if (ex instanceof DOMException && ex.name === 'AbortError') this.isRefused.value = true
      else this.problem.value = ex instanceof Error ? ex.message : String(ex)
    }
  }

  takeFiles(files: FileList) {
    const read = fromFiles(files)
    if (!read) return this.fail(files[0]?.webkitRelativePath.split('/')[0] ?? '')
    if (supportsDirectoryPicker) setPlainPicker('skins', (this.isPlain.value = true))
    this.open(read)
  }

  private fail(name: string) {
    this.problem.value = `“${name}” doesn’t have Rust’s skins.`
  }

  /** Opens the folder from last time. Needs a click. */
  async reopen() {
    const { value: handle } = this.kept
    if (!handle) return
    if ((await handle.requestPermission?.({ mode: 'read' })) === 'granted') this.open(fromFolder(handle))
  }

  // ---------- What has which ----------

  /** Starts over with another map. */
  follow(items: Iterable<LogicItem>) {
    this.worn.clear()
    for (const item of items) if (item.kind === 'options' && item.skin) this.wear(item.object, item.skin)
  }

  /** Behavior changed. Gives the objects that have another skin now. */
  change(items: { before: unknown; after: unknown }[]): number[] {
    const keys: number[] = []
    for (const { before, after } of items as { before: LogicItem | null; after: LogicItem | null }[]) {
      const old = before?.kind === 'options' ? before : null
      const next = after?.kind === 'options' ? after : null
      if (old?.skin === next?.skin && old?.object === next?.object) continue
      if (old?.skin) {
        this.worn.delete(old.object)
        keys.push(old.object)
      }
      if (next?.skin) {
        this.wear(next.object, next.skin)
        keys.push(next.object)
      }
    }
    return [...new Set(keys)]
  }

  private wear(object: number, id: string) {
    this.worn.set(object, id)
    void this.look(id)
  }

  /** The skins of these objects count as loading until `work` is done. */
  async during(objects: number[], work: Promise<unknown>) {
    const ids = new Set(objects.flatMap((x) => this.worn.get(x) ?? []).filter((x) => this.known.get(x)))
    await this.wait(ids, work)
  }

  private async wait(ids: Iterable<string>, work: Promise<unknown>) {
    const all = [...ids]
    for (const id of all) this.loading.set(id, (this.loading.get(id) ?? 0) + 1)
    await work.catch(() => {})
    for (const id of all) {
      const left = this.loading.get(id)! - 1
      if (left) this.loading.set(id, left)
      else this.loading.delete(id)
    }
  }

  private look(id: string) {
    return this.read.value && !this.asked.has(id) ? this.wait([id], this.fetch(id)) : null
  }

  private async fetch(id: string) {
    const { value: read } = this.read
    if (!read) return
    this.asked.add(id)
    const skin = await this.load(read, id).catch(() => null)
    // Another folder was opened meanwhile.
    if (read !== this.read.value) return
    this.known.set(id, skin)
    if (!skin) return
    void this.client?.addSkin(skin).catch(() => {})
    void this.onChange([...this.worn].flatMap(([key, x]) => (x === id ? [key] : [])))
  }

  private async load(read: Read, id: string): Promise<Skin | null> {
    const list = readSkinList((await (await read(id, LIST))?.text()) ?? '')
    if (!list) return null
    const files = new Map<string, Blob>()
    await Promise.all([...filesOf(list.groups), 'icon.png'].map(async (name) => {
      const file = await read(id, name)
      if (file) files.set(name, file)
    }))
    return { id, ...list, files }
  }

  /** Call before anything is drawn out of the game's files. */
  use(client: AssetClient) {
    if (client === this.client) return
    this.client = client
    for (const skin of this.known.values()) if (skin) void client.addSkin(skin).catch(() => {})
  }

  /** What to draw an object with: its prefab, or that with a skin on it. */
  lookOf(object: number, path: string): string
  lookOf(object: number, path: string | undefined): string | undefined
  lookOf(object: number, path: string | undefined) {
    const id = this.worn.get(object)
    return path && id && this.known.get(id) ? withSkin(path, id) : path
  }
}
