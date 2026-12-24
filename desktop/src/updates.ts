import { app, type BrowserWindow, ipcMain } from 'electron'
import updater from 'electron-updater'
import { CantWrite, isPortable, prepare, putInPlace } from './portable'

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

/** Downloads with the installer's updater. Gives the version, null when there is no newer one. */
async function download() {
  const found = await autoUpdater.checkForUpdates()
  if (!found?.downloadPromise) return null
  await found.downloadPromise
  return found.updateInfo.version
}

/** Looks for new releases on GitHub, downloads them beside the work, and tells the page. Without internet it tries again later. */
export function startUpdates(window: () => BrowserWindow | null) {
  let isChecking = false

  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('error', (error) => console.warn('Update:', error.message))
  // Whoever said "Later" gets it now. The installer's updater does that by itself.
  if (isPortable) app.on('will-quit', () => ready && putInPlace(isRestarting))

  const check = async () => {
    if (!app.isPackaged || isChecking || ready) return
    isChecking = true
    try {
      const version = await (isPortable ? prepare() : download())
      if (version) window()?.webContents.send('update-ready', (ready = version), true)
    } catch (ex) {
      // No internet, most likely.
      console.warn('Update:', ex instanceof Error ? ex.message : ex)
      if (ex instanceof CantWrite) window()?.webContents.send('update-ready', ex.version, false)
    }
    isChecking = false
  }

  ipcMain.on('check-for-update', check)
  ipcMain.on('restart', () => {
    if (!ready) return
    // The window goes first: it may hold a map that isn't saved, and an update would not wait for an answer.
    isRestarting = true
    window()?.close()
  })
  void check()
  setInterval(check, EVERY)
}
