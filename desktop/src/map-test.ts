import { createReadStream, createWriteStream, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { app, type BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { MapTest, TestBranch } from '../../app/tools/map-editor/model/desktop'
import { freePort, hasCarbon, installCarbon, installServer, isInstalled, type News, removeServer, RustServer } from './rust-server'
import { findGame } from './skins'

/**
 * Tests a map in the game: a Rust server on this computer runs it, and whoever wants to play joins that with Rust. A newer version of the map takes
 * the place of the old one while the player stays connected, which the mod in `server-mod` does.
 */

/** Rust and Rust Staging at Steam. */
const GAMES = ['252490', '700580']
const PORT = 28915
/** Of the maps the server and Rust download. Rust keeps each of them, so this also finds them to delete them again. */
const NAME = 'map-editor-test'
const OWN_MAP = new RegExp(`^${NAME}_\\d+\\.map$`)
/** How old the server may get before the app asks Steam for a newer one (ms). */
const FRESH = 6 * 60 * 60_000

const own = (...path: string[]) => join(app.getPath('userData'), ...path)
const versionOf = (number: number) => own('map-test', `${number}.map`)
const logFile = () => own('map-test', 'server.log')

interface Kept {
  branch: TestBranch
  /** Where the servers are. */
  home: string
  /** When Steam was asked for a newer server last. */
  checked: Partial<Record<TestBranch, number>>
}

let kept: Kept
let test: MapTest
let window: () => BrowserWindow | null = () => null
let server: RustServer | null = null
let web: { server: Server; origin: string } | null = null
let download: AbortController | null = null
/** Counts the versions of the map. Each has its own address, or the server and Rust would take the old one again. */
let version = 0
/** Where the player goes on the first map. */
let start: number[] | undefined

const isBranch = (x: unknown): x is TestBranch => x === 'public' || x === 'release' || x === 'staging'

export function startMapTest(current: () => BrowserWindow | null) {
  window = current
  kept = { branch: 'public', home: own('rust-server'), checked: {} }
  try {
    Object.assign(kept, JSON.parse(readFileSync(own('map-test.json'), 'utf8')))
  } catch {
    // The first time there is none.
  }
  test = { step: 'off', part: null, branch: kept.branch, home: kept.home, isInstalled: false, isPlaying: false, address: '', memory: 0, problem: '' }

  ipcMain.on('test-watch', () => void look())
  ipcMain.on('test-branch', (_event, branch: unknown) => {
    if (test.step !== 'off' || !isBranch(branch)) return
    kept.branch = branch
    keep()
  })
  ipcMain.on('test-home', () => void pickHome())
  ipcMain.on('test-install', () => void install())
  ipcMain.on('test-remove', () => void remove())
  ipcMain.on('test-bring', (_event, at: unknown) => test.step === 'on' && isPlace(at) && server?.tell({ at }))
  ipcMain.on('test-stop', () => void stop())
  ipcMain.on('test-log', () => shell.showItemInFolder(logFile()))
}

const isPlace = (at: unknown): at is number[] => Array.isArray(at) && at.length === 3 && at.every((x) => Number.isFinite(x))

function show(change: Partial<MapTest>) {
  test = { ...test, ...change }
  window()?.webContents.send('test', test)
}

function keep() {
  try {
    writeFileSync(own('map-test.json'), JSON.stringify(kept))
  } catch {
    // Then it is asked again next time.
  }
  void look()
}

/** Finds out again what may have changed outside of the app. */
async function look() {
  const { branch, home } = kept
  show({ branch, home, isInstalled: await isInstalled(home, branch) })
}

// ---------- The server's files ----------

async function pickHome() {
  if (test.step !== 'off') return
  const { filePaths: [path] } = await dialog.showOpenDialog(window()!, { title: 'Where should the server go? It takes about 9 GB', defaultPath: kept.home, properties: ['openDirectory', 'createDirectory'] })
  if (!path) return
  // One folder of its own, as deleting the server deletes everything in there.
  kept.home = basename(path) === 'Map Editor server' ? path : join(path, 'Map Editor server')
  keep()
}

/** Gives whether it can be started. */
async function install() {
  if (test.step !== 'off') return false
  const { branch, home } = kept
  download = new AbortController()
  const { signal } = download
  show({ step: 'loading', part: null, problem: '' })
  try {
    await installServer(home, branch, (part, isChecking) => show({ part: isChecking ? null : part }), signal)
    if (!signal.aborted) {
      show({ step: 'carbon', part: null })
      await installCarbon(home, branch, signal)
      kept.checked[branch] = Date.now()
    }
  } catch (ex) {
    // Without internet the one that is there still works.
    if (!signal.aborted && !(await isComplete())) show({ problem: problemOf(ex) })
  }
  download = null
  show({ step: 'off', part: null })
  keep()
  return !signal.aborted && isComplete()
}

/** Whether the server can start. Without Carbon a part of the map would be missing. */
const isComplete = async () => (await isInstalled(kept.home, kept.branch)) && hasCarbon(kept.home, kept.branch)

async function remove() {
  if (test.step !== 'off') return
  await removeServer(kept.home, kept.branch).catch((ex) => show({ problem: problemOf(ex) }))
  delete kept.checked[kept.branch]
  keep()
}

// ---------- The test ----------

/** Takes the map from the page, and puts it in the game: into the one that runs, or into a new one. */
export async function takeMap(request: Request, asked: URLSearchParams) {
  if (request.method !== 'PUT' || !request.body) return new Response(null, { status: 404 })
  if (test.step !== 'off' && test.step !== 'on') return new Response('The server is busy.', { status: 409 })
  const places = asked.get('at')?.split(',').map(Number)
  const at = isPlace(places) ? places : undefined
  try {
    await mkdir(own('map-test'), { recursive: true })
    const number = ++version
    await pipeline(Readable.fromWeb(request.body as ReadableStream), createWriteStream(versionOf(number)))
    if (test.step === 'on') {
      show({ step: 'changing', problem: '' })
      server!.tell({ url: await addressOf(number), file: versionOf(number), at })
    } else {
      start = at
      void begin(number)
    }
    return new Response(null, { status: 204 })
  } catch (ex) {
    return new Response(problemOf(ex), { status: 500 })
  }
}

async function begin(number: number) {
  const { branch, home } = kept
  if ((Date.now() - (kept.checked[branch] ?? 0) > FRESH || !(await isComplete())) && !(await install())) return
  show({ step: 'starting', problem: '', memory: 0, isPlaying: false })
  try {
    const mod = await readFile(join(import.meta.dirname, 'MapTest.dll')).catch(() => null)
    if (!mod) throw new Error('This build of the app has no mod for the server. See “Testing a map in the game” in desktop/README.md.')
    const port = await freePort(PORT)
    server = new RustServer(home, branch, hear, (isPortTaken) => fail(isPortTaken ? 'Another server on this computer uses the same port. Test the map again to get another one.' : 'The server stopped by itself.'))
    show({ address: `127.0.0.1:${port}` })
    await server.start(await addressOf(number), port, mod, logFile())
  } catch (ex) {
    fail(problemOf(ex))
  }
}

function fail(problem: string) {
  if (test.step === 'off') return
  void stop()
  show({ problem })
}

function hear({ state, memory, problem }: News) {
  if (state === 'started') show({ step: 'on' })
  else if (state === 'joined') {
    if (start) server?.tell({ at: start })
    start = undefined
    show({ isPlaying: true })
  } else if (state === 'left') show({ isPlaying: false })
  else if (state === 'changing') show({ step: 'changing' })
  else if (state === 'changed') {
    show({ step: 'on', memory: memory ?? 0 })
    void forget(version)
  } else if (state === 'refused') show({ step: 'on', problem: `The server didn’t take the map. ${problem ?? ''}` })
  else fail(`The server couldn’t change the map. ${problem ?? ''}`)
}

/** Also when the app closes. */
export async function stop() {
  download?.abort()
  if (!server) return test.step === 'starting' ? show({ step: 'off' }) : undefined
  const hasPlayers = test.step === 'on' || test.step === 'changing'
  const old = server
  server = null
  web?.server.close()
  web = null
  show({ step: 'stopping', isPlaying: false })
  await old.stop(hasPlayers)
  await forget()
  show({ step: 'off', memory: 0 })
}

/** Deletes the maps of the test but one: ours, and those Rust downloaded if Steam has it. */
async function forget(but?: number) {
  for (const file of await readdir(own('map-test')).catch(() => [])) if (/^\d+\.map$/.test(file) && file !== `${but}.map`) await rm(own('map-test', file), { force: true }).catch(() => {})
  for (const game of GAMES) {
    const folder = await findGame(game).catch(() => null)
    if (folder) await forgetIn(join(folder, 'maps'), but !== undefined)
  }
}

async function forgetIn(maps: string, keepsNewest: boolean) {
  const all = await Promise.all((await readdir(maps).catch(() => [])).filter((x) => OWN_MAP.test(x)).map(async (x) => ({ path: join(maps, x), time: (await stat(join(maps, x)).catch(() => null))?.mtimeMs ?? 0 })))
  all.sort((a, b) => b.time - a.time)
  // Rust still has the newest one open.
  for (const { path } of all.slice(keepsNewest ? 1 : 0)) await rm(path, { force: true }).catch(() => {})
}

/** The server and Rust only take maps from an address, so the app has one for them. */
async function addressOf(number: number) {
  if (!web) {
    const server = createServer((request, response) => {
      const [, asked] = new RegExp(`^/(\\d+)/${NAME}\\.map$`).exec(request.url ?? '') ?? []
      if (!asked || `http://${request.headers.host}` !== web?.origin) return void response.writeHead(404).end()
      stat(versionOf(Number(asked))).then(({ size }) => {
        response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size })
        if (request.method === 'HEAD') response.end()
        else pipeline(createReadStream(versionOf(Number(asked))), response).catch(() => {})
      }, () => response.writeHead(404).end())
    })
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
    web = { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
  }
  return `${web.origin}/${number}/${NAME}.map`
}

const problemOf = (ex: unknown) => {
  if ((ex as NodeJS.ErrnoException).code === 'ENOSPC') return 'There is no room left on the disk.'
  return ex instanceof Error ? ex.message : String(ex)
}
