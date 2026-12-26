import { app, type BrowserWindow, ipcMain } from 'electron'
import type { AppUpdate } from '../../app/tools/map-editor/model/desktop'
import { CantWrite, isNewer, isPortable, newest, prepare, putInPlace, type Release } from './portable'

const EVERY = 4 * 60 * 60 * 1000

/** Only releases get a version. Without one, somebody built the app to try their own code, and a release would take its place. */
const isRelease = app.isPackaged && app.getVersion() !== '0.0.0'

/** The version that is downloaded and only has to be put in place. */
let ready = ''
/** Set once the user asked for the new version, until the window is closed or they decide to stay. */
let isRestarting = false
export const stay = () => (isRestarting = false)

/** Installs the new version if that is why the app closes. Gives whether it is. */
export function installIfAsked() {
  if (!isRestarting) return false
  app.quit()
  return true
}

/** What is new since the version that runs. */
const newsOf = ({ news }: Release) => (Array.isArray(news) ? news.filter((x) => isNewer(x.version, app.getVersion()) && x.changes.length) : [])

/** Looks for new releases on GitHub, downloads them beside the work, and tells the page. Without internet it tries again later. */
export function startUpdates(window: () => BrowserWindow | null) {
  let isChecking = false
  let update: AppUpdate | null = null
  const tell = (next: AppUpdate | null) => window()?.webContents.send('update', (update = next))

  // There are no installers after this version, so an installed app can only tell people to get the zip.
  if (isRelease && !isPortable) update = { version: app.getVersion(), current: app.getVersion(), state: 'moved', part: 0, size: 0, news: [] }
  // Whoever closes the app before it restarts gets it now.
  app.on('will-quit', () => ready && putInPlace(isRestarting))

  const check = async () => {
    if (!isRelease || !isPortable || isChecking || ready) return
    isChecking = true
    try {
      const release = await newest()
      if (release) {
        const found: AppUpdate = { version: release.version, current: app.getVersion(), state: 'loading', part: 0, size: release.size || 0, news: newsOf(release) }
        tell(found)
        let told = 0
        const onPart = (part: number) => {
          if (Date.now() - told < 200) return
          told = Date.now()
          tell({ ...found, part })
        }
        await prepare(release, onPart)
        ready = release.version
        tell({ ...found, state: 'ready', part: 1 })
      }
    } catch (ex) {
      // No internet, most likely.
      console.warn('Update:', ex instanceof Error ? ex.message : ex)
      if (update) tell(ex instanceof CantWrite ? { ...update, state: 'blocked' } : null)
    }
    isChecking = false
  }

  ipcMain.on('check-for-update', check)
  ipcMain.on('watch-update', () => update && tell(update))
  ipcMain.on('restart', () => {
    if (!ready) return
    // The window goes first: it may hold a map that isn't saved, and an update would not wait for an answer.
    isRestarting = true
    window()?.close()
  })
  void check()
  setInterval(check, EVERY)
}
