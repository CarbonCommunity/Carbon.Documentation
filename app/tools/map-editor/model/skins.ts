import { computed, ref, shallowReactive, shallowRef } from 'vue'
import type { AssetClient } from '../../rust-files/client'
import { loadHandle, storeHandle, supportsDirectoryPicker } from '../../rust-files/folder'
import { isWindows, needsPlainPicker, setPlainPicker } from '../../rust-files/plain-picker'
import { filesOf, pictureSkin, readSkinList, type Skin, withSkin } from '../../rust-files/skin'
import { desktopApp } from './desktop'
import type { LogicItem } from './logic'
import { blobOf, pictureId } from './pictures'

/** Rust's number at Steam, which its skins are in a folder of. */
const RUST = '252490'
const LIST = 'manifest.txt'
/** Where that folder is, from any of the folders around it. */
const WAYS = [[RUST], ['content', RUST], ['workshop', 'content', RUST], ['steamapps', 'workshop', 'content', RUST]]

/** A page of the skins on Steam's Workshop. */
export interface SkinList {
  pages: number
  skins: { id: string; name: string; picture: string }[]
}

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

/** A picture of someone's own hides what the skin would show. */
const lookIn = (item: LogicItem | null) => {
  if (item?.kind !== 'options') return undefined
  return item.pictures?.[0] ? pictureId(item.pictures[0]) : item.skin || undefined
}

/** The skins of what is placed, out of Steam's folder on this computer, and people's own pictures on signs. */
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
  /** Only the app can have Steam download skins, with a tool of Steam's that it gets the first time. */
  readonly canGet = typeof window !== 'undefined' && !!desktopApp()
  readonly hasTool = ref(false)
  /** Whether the window with Steam's skins is open. */
  readonly isBrowsing = ref(false)
  /** Skins Steam is downloading. */
  readonly getting = shallowReactive(new Set<string>())
  /** Why Steam didn't give a skin. */
  readonly refused = shallowReactive(new Map<string, string>())
  private readonly wanted = new Set<string>()
  private readonly asked = new Set<string>()
  /** The skin of each object that has one, or the picture on it. */
  private readonly worn = new Map<number, string>()
  private client: AssetClient | null = null
  /** Set by the view: these look different now. */
  onChange: (keys: number[]) => unknown = () => {}

  constructor() {
    void this.wake()
  }

  private async wake() {
    if (typeof window === 'undefined') return
    if (this.canGet) {
      this.hasTool.value = !!(await fetch('/workshop/tool').catch(() => null))?.ok
      return this.open(fromApp)
    }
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
    for (const id of new Set(this.worn.values())) if (!this.known.get(id)) void this.look(id)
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
    for (const item of items) this.wear(item)
  }

  /** Behavior changed. Gives the objects that have another skin now. */
  change(items: { before: unknown; after: unknown }[]): number[] {
    const keys: number[] = []
    for (const { before, after } of items as { before: LogicItem | null; after: LogicItem | null }[]) {
      const old = before?.kind === 'options' ? before : null
      const next = after?.kind === 'options' ? after : null
      const [was, is] = [lookIn(old), lookIn(next)]
      if (was === is && old?.object === next?.object) continue
      if (old && was) {
        this.worn.delete(old.object)
        keys.push(old.object)
      }
      if (next && is) {
        this.wear(next)
        keys.push(next.object)
      }
    }
    return [...new Set(keys)]
  }

  private wear(item: LogicItem) {
    const id = lookIn(item)
    if (!id || item.kind !== 'options') return
    this.worn.set(item.object, id)
    const picture = item.pictures?.[0]
    if (!picture) void this.look(id)
    // Its file is in the map, so there is nothing to look for.
    else if (!this.known.has(id)) {
      const skin = pictureSkin(id, blobOf(picture))
      this.known.set(id, skin)
      void this.client?.addSkin(skin).catch(() => {})
    }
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
    let skin = await this.load(read, id).catch(() => null)
    if (!skin && this.canGet && (this.hasTool.value || this.wanted.has(id)) && (await this.get(id))) skin = await this.load(read, id).catch(() => null)
    // Another folder was opened meanwhile.
    if (read !== this.read.value) return
    this.take(id, skin)
  }

  private take(id: string, skin: Skin | null) {
    this.known.set(id, skin)
    if (!skin) return
    void this.client?.addSkin(skin).catch(() => {})
    void this.onChange([...this.worn].flatMap(([key, x]) => (x === id ? [key] : [])))
  }

  /** Has Steam download a skin. */
  private async get(id: string) {
    this.getting.add(id)
    this.refused.delete(id)
    try {
      const response = await fetch(`/workshop/skins/${id}`, { method: 'POST' })
      if (response.ok) this.hasTool.value = true
      else this.refused.set(id, await response.text())
      return response.ok
    } catch {
      return false
    } finally {
      this.getting.delete(id)
    }
  }

  /** Someone wants this skin, also if it has to be downloaded. */
  want(id: string) {
    this.wanted.add(id)
    if (this.known.get(id) === null) {
      this.known.delete(id)
      this.asked.delete(id)
    }
    void this.look(id)
  }

  /** Steam may have downloaded a missing skin since. */
  async lookAgain(id: string) {
    const { value: read } = this.read
    if (!read || this.known.get(id) !== null) return
    const skin = await this.load(read, id).catch(() => null)
    if (skin && read === this.read.value && this.known.get(id) === null) this.take(id, skin)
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
