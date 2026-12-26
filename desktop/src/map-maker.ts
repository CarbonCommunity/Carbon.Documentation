import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, type BrowserWindow, ipcMain, shell } from 'electron'
import type { MapMaking } from '../../app/tools/map-editor/model/desktop'
import { readyServer, whereIs } from './map-test'
import { freePort, isBranch, type News, readMod, RustServer } from './rust-server'

/**
 * Makes maps with Rust's own generator: a server on this computer starts with the editor's plan, and is ended again as soon as it has written
 * the map. The mod in `server-mod` puts the plan in.
 */

/** Not the one of the test, as both may run. */
const PORT = 28965
const IDENTITY = 'map-editor-make'
const own = (...path: string[]) => join(app.getPath('userData'), 'map-make', ...path)

let window: () => BrowserWindow | null = () => null
let stopping: AbortController | null = null
/** The map that is being made, with the end of its server. */
let work: Promise<unknown> = Promise.resolve()

export function startMapMaker(current: () => BrowserWindow | null) {
  window = current
  ipcMain.on('make-stop', stopMaking)
  ipcMain.on('make-log', () => shell.showItemInFolder(own('server.log')))
}

/** Also when the app closes. */
export function stopMaking() {
  stopping?.abort()
  return work
}

const say = (making: MapMaking) => window()?.webContents.send('make', making)

/** `POST /make/map?branch=&size=&seed=` with the files of a plan gives the map. `GET /make/report` then has what the generator says about it, and `GET /make/live` how far the world is meanwhile. */
export async function serveMaker(what: string, request: Request, asked: URLSearchParams) {
  if (what === 'report' && request.method === 'GET') {
    const report = await readFile(own('report.json')).catch(() => null)
    return report ? new Response(report as BodyInit, { headers: { 'Content-Type': 'application/json' } }) : new Response(null, { status: 404 })
  }
  if (what === 'live' && request.method === 'GET') {
    const picture = await readFile(own('live.bin')).catch(() => null)
    return picture ? new Response(picture as BodyInit) : new Response(null, { status: 404 })
  }
  const branch = asked.get('branch')
  const [size, seed] = ['size', 'seed'].map((x) => Number(asked.get(x) || NaN))
  if (what !== 'map' || request.method !== 'POST' || !isBranch(branch) || !(Number.isInteger(size) && size >= 1000 && size <= 6000) || !(Number.isInteger(seed) && seed >= 0 && seed <= 2147483647)) return new Response(null, { status: 404 })
  if (stopping) return new Response('Rust is making another map already.', { status: 409 })
  const { signal } = (stopping = new AbortController())
  let onEnd = () => {}
  work = new Promise<void>((resolve) => (onEnd = resolve))
  let server: RustServer | null = null
  try {
    await rm(own(), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    await mkdir(own(), { recursive: true })
    for (const [name, file] of await request.formData()) {
      if (typeof file === 'string' || !/^[\w-]+\.(json|bin)$/.test(name)) continue
      await writeFile(own(name), Buffer.from(await file.arrayBuffer()))
    }
    await readyServer(branch, signal, (step, part) => say(step === 'moving' ? { text: 'Moving Rust’s server to the app’s folder', part } : step === 'loading' ? { text: 'Getting Rust’s server', part } : { text: 'Getting Carbon', part: null }))
    signal.throwIfAborted()
    say({ text: 'Starting Rust', part: null })
    const mod = await readMod()
    const port = await freePort(PORT)
    const path = await new Promise<string>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      const hear = ({ state, url, text, part, problem, hasPicture }: News) => {
        if (state === 'making') say({ text: text ?? 'Making the map', part: part ?? null, hasPicture })
        else if (state === 'made' && url) resolve(url)
        else if (state === 'broken') reject(new Error(problem || 'Rust couldn’t make this map.'))
        // It never gets that far with a plan.
        else if (state === 'started') reject(new Error('Rust didn’t take the plan for this map.'))
      }
      server = new RustServer(whereIs(branch), branch, IDENTITY, hear, () => reject(new Error('Rust’s server stopped before the map was done.')))
      server.start({ 'server.worldsize': size, 'server.seed': seed }, port, mod, own('server.log'), { MAP_EDITOR_PLAN: own() }).catch(reject)
    })
    await copyFile(path, own('made.map'))
    return new Response((await readFile(own('made.map'))) as BodyInit, { headers: { 'Content-Type': 'application/octet-stream' } })
  } catch (ex) {
    return new Response(signal.aborted ? 'Stopped' : ex instanceof Error ? ex.message : String(ex), { status: signal.aborted ? 499 : 500 })
  } finally {
    await (server as RustServer | null)?.stop(false).catch(() => {})
    stopping = null
    onEnd()
  }
}
