import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import type { AppUpdate, ToolId, Waits, Work } from '../../app/tools/map-editor/model/desktop'
import { CantWrite, isNewer, isPortable, newest, prepare, putInPlace, type Release } from './portable'
import { isTool, openTools, senderOf, tellAll, windowOf } from './windows'

const EVERY = 4 * 60 * 60 * 1000
/** Time until the app restarts by itself, while somebody uses a tool and while nobody does (s). */
const IN_USE = 10 * 60
const UNUSED = 15
/** After something couldn't be kept (s). */
const AGAIN = 60
/** How long a window may take to keep its work (ms). */
const PATIENCE = 60_000

/** Only releases get a version. Without one, somebody built the app to try their own code, and a release would take its place. */
const isRelease = app.isPackaged && app.getVersion() !== '0.0.0'

/** The version that is downloaded and only has to be put in place. */
let ready = ''
/** Set once the app closes for the new version, until it is closed or somebody decides to stay. */
let isRestarting = false
let update: AppUpdate | null = null

// ---------- Between two runs ----------

/** The version the app closed for, and the tools that were open. If that version still has to be put in place after that, it didn't work, and trying by itself would never end. */
interface Restart {
  version: string
  tools: ToolId[]
}
const note = () => join(app.getPath('userData'), 'restart.json')

function lastRestart(): Restart | null {
  try {
    const { version, tools } = JSON.parse(readFileSync(note(), 'utf8')) as Restart
    return { version: String(version), tools: tools.filter(isTool) }
  } catch {
    return null
  }
}

/** What to open: the tools that were there before a new version, or the start page. */
export function toolsBefore(): ToolId[] {
  const tools = process.argv.includes('--updated') ? lastRestart()?.tools : null
  return tools?.length ? tools : ['home']
}

// ---------- What the windows are doing ----------

const works = new Map<ToolId, Work>()
const isWaiting = (x: unknown): x is Waits => x === '' || x === 'busy' || x === 'shared' || x === 'files'
const all = (): Work => {
  const list = [...works.values()]
  // The first of these is the hardest to end early.
  return { isInUse: list.some((x) => x.isInUse), waits: (['busy', 'files', 'shared'] as const).find((x) => list.some((y) => y.waits === x)) ?? '' }
}

function noteWork(change: () => void) {
  const before = all()
  change()
  const work = all()
  if (!update || (work.isInUse === before.isInUse && work.waits === before.waits)) return
  tell({ ...update, work, left: work.isInUse === before.isInUse ? update.left : timeFor(work) })
}

/** The window is gone or starts over. */
export const forgetWork = (id: ToolId) => noteWork(() => works.delete(id))
const timeFor = (work: Work) => (work.isInUse ? IN_USE : UNUSED)

function tell(next: AppUpdate | null) {
  update = next
  tellAll('update', update)
}

// ---------- Restarting ----------

export function stay() {
  if (!isRestarting) return
  isRestarting = false
  rmSync(note(), { force: true })
  if (update) tell({ ...update, isLeaving: false, left: timeFor(update.work) })
}

/** Installs the new version if that is why the app closes. Gives whether it is. */
export function installIfAsked() {
  if (!isRestarting) return false
  app.quit()
  return true
}

let round = 0
/** Has a window keep its work. Gives whether it can close without losing any. */
function keep(id: ToolId) {
  const window = windowOf(id)
  // Before the page is up there is nothing to keep.
  if (!window || !works.has(id)) return Promise.resolve(true)
  const number = ++round
  return new Promise<boolean>((resolve) => {
    const done = (isKept: boolean) => {
      clearTimeout(timer)
      ipcMain.off('kept', hear)
      window.off('closed', gone)
      resolve(isKept)
    }
    const hear = (_event: unknown, answered: unknown, isKept: unknown) => answered === number && done(isKept === true)
    const gone = () => done(true)
    const timer = setTimeout(done, PATIENCE, false)
    ipcMain.on('kept', hear)
    window.on('closed', gone)
    window.webContents.send('keep', number)
  })
}

const PROBLEMS: Partial<Record<ToolId, string>> = {
  'map-editor': 'The newest changes to your map couldn’t be kept on this computer. Save it with Ctrl S, then update.',
  'layout-designer': 'Your layouts couldn’t be saved. Save them as a file in the Layout Designer, then update.',
  'control-panel': 'Some files you changed aren’t saved on the server yet. Save or close them in the Control Panel, then update.',
}

async function restart() {
  if (!ready || !update || update.isLeaving) return
  tell({ ...update, isLeaving: true, problem: '' })
  // All of them first: once a window is closed, there is no way back.
  const tools = openTools()
  const kept = await Promise.all(tools.map(keep))
  const failed = tools.find((_x, i) => !kept[i])
  if (failed) return tell({ ...update, isLeaving: false, left: AGAIN, problem: PROBLEMS[failed] ?? 'Something isn’t saved yet.' })
  try {
    writeFileSync(note(), JSON.stringify({ version: ready, tools } satisfies Restart))
  } catch {
    // Then it only opens the start page after this.
  }
  isRestarting = true
  // One by one: something may have been changed in the last moment, and they can still decide to stay.
  for (const id of tools) {
    const window = windowOf(id)
    if (!window) continue
    const isClosed = new Promise<void>((resolve) => window.once('closed', resolve))
    window.close()
    while (isRestarting && windowOf(id) === window) await Promise.race([isClosed, new Promise((resolve) => setTimeout(resolve, 100))])
    if (!isRestarting) return
  }
}

let last = Date.now()
function tick() {
  const now = Date.now()
  // After the computer slept, there is still time.
  const passed = Math.min(2, (now - last) / 1000)
  last = now
  if (update?.state !== 'ready' || update.hasFailed || update.isLeaving || update.work.waits) return
  tell({ ...update, left: Math.max(0, update.left - passed) })
  if (!update.left) void restart()
}

// ---------- Looking for new versions ----------

/** What is new since the version that runs. */
const newsOf = ({ news }: Release) => (Array.isArray(news) ? news.filter((x) => isNewer(x.version, app.getVersion()) && x.changes.length) : [])

/** Looks for new releases on GitHub, downloads them beside the work, and tells the pages. Without internet it tries again later. */
export function startUpdates() {
  const failed = lastRestart()?.version
  const begin = (state: AppUpdate['state'], version: string, size = 0, news: AppUpdate['news'] = []): AppUpdate => {
    const work = all()
    return { version, current: app.getVersion(), state, part: 0, size, news, left: timeFor(work), hasFailed: version === failed, isLeaving: false, problem: '', work }
  }

  // There are no installers after this version, so an installed app can only tell people to get the zip.
  if (isRelease && !isPortable) update = begin('moved', app.getVersion())
  // Whoever closes the app before it restarts gets it now.
  app.on('will-quit', () => ready && putInPlace(isRestarting))

  let isChecking = false
  const check = async () => {
    if (!isRelease || !isPortable || isChecking || ready) return
    isChecking = true
    try {
      const release = await newest()
      if (release) {
        tell(begin('loading', release.version, release.size || 0, newsOf(release)))
        let told = 0
        const onPart = (part: number) => {
          if (Date.now() - told < 200) return
          told = Date.now()
          tell({ ...update!, part })
        }
        await prepare(release, onPart)
        ready = release.version
        tell({ ...update!, state: 'ready', part: 1, left: timeFor(all()) })
      }
    } catch (ex) {
      // No internet, most likely.
      console.warn('Update:', ex instanceof Error ? ex.message : ex)
      if (update) tell(ex instanceof CantWrite ? { ...update, state: 'blocked' } : null)
    }
    isChecking = false
  }

  ipcMain.on('work', (event, work: Work) => {
    const id = openTools().find((x) => windowOf(x) === senderOf(event))
    if (id && isWaiting(work?.waits)) noteWork(() => works.set(id, { isInUse: !!work.isInUse, waits: work.waits }))
  })
  ipcMain.on('check-for-update', check)
  ipcMain.on('watch-update', (event) => update && event.sender.send('update', update))
  ipcMain.on('restart', () => void restart())
  setInterval(tick, 500)
  void check()
  setInterval(check, EVERY)
}
