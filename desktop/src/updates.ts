import { app, type BrowserWindow, ipcMain } from 'electron'
import updater from 'electron-updater'
import type { AppUpdate } from '../../app/tools/map-editor/model/desktop'
import { CantWrite, isNewer, isPortable, newest, prepare, putInPlace, type Release } from './portable'

const { autoUpdater } = updater
const EVERY = 4 * 60 * 60 * 1000

/** The version that is downloaded and only has to be put in place. */
let ready = ''
/** Set once the user asked for the new version, until the window is closed or they decide to stay. */
let isRestarting = false
export const stay = () => (isRestarting = false)

/** Installs the new version if that is why the app closes. Gives whether it is. */
export function installIfAsked() {
  if (!isRestarting) return false
  if (isPortable) app.quit()
  else autoUpdater.quitAndInstall(true, true)
  return true
}

/** Downloads with the installer's updater. */
async function download(onPart: (part: number) => void) {
  const onProgress = ({ percent }: { percent: number }) => onPart(percent / 100)
  autoUpdater.on('download-progress', onProgress)
  try {
    const found = await autoUpdater.checkForUpdates()
    if (!found?.downloadPromise) throw new Error('The installer’s updater found nothing')
    await found.downloadPromise
  } finally {
    autoUpdater.off('download-progress', onProgress)
  }
}

/** What is new since the version that runs. */
const newsOf = ({ news }: Release) => (Array.isArray(news) ? news.filter((x) => isNewer(x.version, app.getVersion()) && x.changes.length) : [])

/** Looks for new releases on GitHub, downloads them beside the work, and tells the page. Without internet it tries again later. */
export function startUpdates(window: () => BrowserWindow | null) {
  let isChecking = false
  let update: AppUpdate | null = null
  const tell = (next: AppUpdate | null) => window()?.webContents.send('update', (update = next))

  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('error', (error) => console.warn('Update:', error.message))
  // Whoever closes the app before it restarts gets it now. The installer's updater does that by itself.
  if (isPortable) app.on('will-quit', () => ready && putInPlace(isRestarting))

  const check = async () => {
    if (!app.isPackaged || isChecking || ready) return
    isChecking = true
    try {
      const release = await newest()
      if (release) {
        const found: AppUpdate = { version: release.version, current: app.getVersion(), state: 'loading', part: 0, size: (isPortable && release.size) || 0, news: newsOf(release) }
        tell(found)
        let told = 0
        const onPart = (part: number) => {
          if (Date.now() - told < 200) return
          told = Date.now()
          tell({ ...found, part })
        }
        await (isPortable ? prepare(release, onPart) : download(onPart))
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
