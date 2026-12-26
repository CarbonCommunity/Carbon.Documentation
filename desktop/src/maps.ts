import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, readFileSync, writeFileSync } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { app, type BrowserWindow, ipcMain } from 'electron'
import type { AppMap } from '../../app/tools/map-editor/model/desktop'

/** Maps opened from outside: by a double click, dropped on the app's icon, or from the list in the taskbar. The page only gets to know them by a number, and can't ask for any other file. */
interface Known {
  id: string
  path: string
}

/** The taskbar shows ten. */
const MOST = 10
const MAP = /\.map$/i
const list = () => join(app.getPath('userData'), 'maps.json')

let known: Known[] = []
let waiting: Known | null = null
let canOpen = false
let window: () => BrowserWindow | null = () => null
let openEditor: () => void = () => {}

function load() {
  try {
    known = (JSON.parse(readFileSync(list(), 'utf8')) as Known[]).filter((x) => typeof x.id === 'string' && MAP.test(x.path))
  } catch {
    // The first time there is none.
  }
}

/** Moves it to the top, or puts it there. */
function note(path: string) {
  const map = known.find((x) => x.path.toLowerCase() === path.toLowerCase()) ?? { id: randomUUID(), path }
  known = [map, ...known.filter((x) => x !== map)].slice(0, MOST)
  save()
  return map
}

function save() {
  try {
    writeFileSync(list(), JSON.stringify(known))
  } catch {
    // Then the list is shorter next time.
  }
  showInTaskbar()
}

/** The list a right click on the app in the taskbar shows. */
function showInTaskbar() {
  const start = app.isPackaged ? '' : `"${app.getAppPath()}" `
  // Windows refuses a list with nothing in it.
  app.setJumpList(!known.length ? [] : [{
    type: 'custom',
    name: 'Recent maps',
    items: known.map(({ path }) => ({ type: 'task', title: basename(path).replace(MAP, ''), description: path, program: process.execPath, args: `${start}"${path}"`, iconPath: process.execPath, iconIndex: 0 })),
  }])
}

/** Opens the map among what the app was started with. Gives whether there is one. */
export function openFrom(args: string[], folder: string) {
  const path = args.slice(1).find((x) => !x.startsWith('-') && MAP.test(x))
  if (path) openMap(resolve(folder, path))
  return !!path
}

/** Opens a map in the editor, which may have to start first. */
export function openMap(path: string) {
  if (!MAP.test(path)) return
  waiting = note(path)
  openEditor()
  send()
}

function send() {
  if (!canOpen || !waiting) return
  window()?.webContents.send('open-map', waiting.id, basename(waiting.path))
  waiting = null
}

export function startMaps(current: () => BrowserWindow | null, open: () => void) {
  window = current
  openEditor = open
  load()
  // What somebody took off the list must not come back.
  const removed = new Set(app.getJumpListSettings().removedItems.map((x) => x.description?.toLowerCase()))
  known = known.filter((x) => !removed.has(x.path.toLowerCase()))
  showInTaskbar()
  ipcMain.on('can-open-maps', () => {
    canOpen = true
    send()
  })
  ipcMain.handle('recent-maps', recent)
  ipcMain.on('open-recent-map', (_event, id: unknown) => {
    const map = known.find((x) => x.id === id)
    if (map) openMap(map.path)
  })
  ipcMain.on('note-map', (_event, path: unknown) => typeof path === 'string' && MAP.test(path) && note(path))
}

/** For the start page. One that is gone stays known, as its disk may only be unplugged. */
async function recent(): Promise<AppMap[]> {
  const all = await Promise.all(known.map(async ({ id, path }) => {
    const file = await stat(path).catch(() => null)
    return file && { id, name: basename(path).replace(MAP, ''), folder: basename(dirname(path)) || dirname(path), time: file.mtimeMs }
  }))
  return all.filter((x) => x !== null)
}

/** The page is gone or starts over, and asks again once it is ready. */
export const stopSending = () => (canOpen = false)

const problemOf = (ex: unknown) => {
  const { code } = ex as NodeJS.ErrnoException
  if (code === 'ENOENT') return 'The file isn’t where it was. It was moved, renamed or deleted.'
  if (code === 'EPERM' || code === 'EACCES') return 'Windows doesn’t let the app write there. Use “Save as” in the File menu and pick another folder.'
  if (code === 'ENOSPC') return 'There is no room left on the disk.'
  if (code === 'EBUSY') return 'Another program is using the file.'
  return ex instanceof Error ? ex.message : String(ex)
}

let count = 0
/** Reads and writes one of the known maps for the page. */
export async function serveMap(id: string, request: Request) {
  const path = known.find((x) => x.id === id)?.path
  if (!path) return new Response('The app doesn’t know where this map is anymore. Open it once more.', { status: 404 })
  try {
    if (request.method === 'PUT') {
      // Under another name first: whatever goes wrong, the old map is still there.
      const part = `${path}.${process.pid}-${++count}.part`
      try {
        await pipeline(Readable.fromWeb(request.body as ReadableStream), createWriteStream(part))
        await rename(part, path)
      } catch (ex) {
        await rm(part, { force: true })
        throw ex
      }
    }
    const { mtimeMs, size } = await stat(path)
    const headers = { 'Content-Type': 'application/octet-stream', 'X-Time': String(Math.round(mtimeMs)), 'Cache-Control': 'no-store', ...(request.method === 'GET' ? { 'Content-Length': String(size) } : {}) }
    return new Response(request.method === 'GET' ? (Readable.toWeb(createReadStream(path, { highWaterMark: 1024 * 1024 })) as unknown as BodyInit) : null, { headers })
  } catch (ex) {
    return new Response(problemOf(ex), { status: 500 })
  }
}
