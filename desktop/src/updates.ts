import { app, type BrowserWindow, ipcMain } from 'electron'
import updater from 'electron-updater'

const { autoUpdater } = updater
const EVERY = 4 * 60 * 60 * 1000

/** Set once the user asked for the new version, until the window is closed or they decide to stay. */
let isRestarting = false
export const stay = () => (isRestarting = false)

/** Installs the new version if that is why the app closes. Gives whether it is. */
export function installIfAsked() {
  if (isRestarting) autoUpdater.quitAndInstall(true, true)
  return isRestarting
}

/** Looks for new releases on GitHub, downloads them beside the work, and tells the page. Without internet it tries again later. */
export function startUpdates(window: () => BrowserWindow | null) {
  let isChecking = false
  let ready = ''

  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('error', (error) => console.warn('Update:', error.message))
  autoUpdater.on('update-downloaded', ({ version }) => {
    ready = version
    window()?.webContents.send('update-ready', version)
  })

  const check = async () => {
    if (!app.isPackaged || isChecking || ready) return
    isChecking = true
    try {
      await (await autoUpdater.checkForUpdates())?.downloadPromise
    } catch {
      // No internet, most likely. The error event has written it down.
    }
    isChecking = false
  }

  ipcMain.on('check-for-update', check)
  ipcMain.on('restart', () => {
    if (!ready) return
    // The window goes first: it may hold a map that isn't saved, and the installer would not wait for an answer.
    isRestarting = true
    window()?.close()
  })
  void check()
  setInterval(check, EVERY)
}
