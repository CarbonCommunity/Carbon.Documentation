import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron'
import { ORIGIN, serveFiles } from './files'
import { startMapMaker, stopMaking } from './map-maker'
import { startMapTest, stop as stopMapTest } from './map-test'
import { openFrom, startMaps, stopSending } from './maps'
import { lastPlace, rememberPlace } from './place'
import { startSteam } from './steam'
import { installIfAsked, startUpdates, stay } from './updates'

const SITE = 'https://carbonmod.gg'
/** What the editor uses. Everything else is refused. */
const ALLOWED = new Set(['fileSystem', 'fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write', 'persistent-storage'])

let window: BrowserWindow | null = null

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])
// Laptops with two graphics cards give apps the slow one unless asked.
app.commandLine.appendSwitch('force_high_performance_gpu')
// Even in a folder the user picked, Chromium leaves out every file that is in Program Files, without a word. Rust is there with Steam.
// Only the app's own page runs in here, and it still sees nothing the user didn't pick. Look at this again with a new Electron.
app.commandLine.appendSwitch('disable-features', 'FileSystemAccessDirectoryIterationBlocklistCheck')

// Two of them would write over each other's map.
if (!app.requestSingleInstanceLock()) app.quit()
else {
  // So Windows shows its windows and its list of maps as one program in the taskbar.
  app.setAppUserModelId('gg.carbonmod.map-editor')
  app.on('second-instance', (_event, args, folder) => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
    openFrom(args, folder)
  })
  app.on('window-all-closed', () => void stopEverything().catch(() => {}).then(() => installIfAsked() || app.quit()))
  void app.whenReady().then(start)
}

/** No server goes on without the app. */
const stopEverything = () => Promise.all([stopMapTest(), stopMaking()])

function start() {
  Menu.setApplicationMenu(null)
  const own = session.defaultSession
  const isOurs = (url: string | undefined) => !!url && (url === ORIGIN || url.startsWith(`${ORIGIN}/`))
  serveFiles(own, import.meta.dirname)
  own.setPermissionRequestHandler((_contents, permission, answer, { requestingUrl }) => answer(ALLOWED.has(permission) && isOurs(requestingUrl)))
  own.setPermissionCheckHandler((_contents, permission, origin) => ALLOWED.has(permission) && isOurs(origin))
  // Chromium keeps pages out of Program Files, which is where Steam puts Rust. Only what the user picked gets here.
  own.on('file-system-access-restricted', (_event, { origin }, answer) => answer(isOurs(origin) ? 'allow' : 'deny'))

  startMaps(() => window)
  startSteam(() => window)
  startMapTest(() => window)
  startMapMaker(() => window)
  ipcMain.on('progress', (_event, part: number | null) => {
    window?.setProgressBar(part ?? -1)
    // Windows gives a window behind others little of the processor, and opening or making a map took several times as long there.
    window?.webContents.setBackgroundThrottling(part === null)
  })
  open()
  startUpdates(() => window)
}

function open() {
  const place = lastPlace()
  window = new BrowserWindow({
    ...(place?.bounds ?? { width: 1600, height: 1000 }),
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#1b1c18',
    title: 'Carbon Map Editor',
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  const { webContents } = window
  window.once('ready-to-show', () => {
    if (place?.isMaximized !== false) window?.maximize()
    window?.show()
  })
  window.on('close', () => rememberPlace(window!))
  window.on('closed', () => (window = null))

  // Links lead to the site, in the user's own browser.
  webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`${ORIGIN}/`)) void shell.openExternal(SITE + url.slice(ORIGIN.length))
    else if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  webContents.on('will-navigate', (event) => event.preventDefault())

  // A browser asks by itself when the editor holds unsaved work. Electron would just not close.
  webContents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(window!, {
      type: 'warning',
      message: 'Close without saving?',
      detail: 'The newest changes to your map aren’t saved yet.',
      buttons: ['Close', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    if (answer === 0) event.preventDefault()
    else stay()
  })
  if (!app.isPackaged) webContents.on('before-input-event', (_event, { type, key }) => type === 'keyDown' && key === 'F12' && webContents.toggleDevTools())

  webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return
    stopSending()
    void stopMaking()
  })
  // The map is kept on this computer while someone works on it, so starting over brings it back. Not again and again.
  let crashedAt = 0
  webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || reason === 'killed') return
    const isAgain = Date.now() - crashedAt < 60_000
    crashedAt = Date.now()
    if (isAgain) {
      const answer = dialog.showMessageBoxSync(window!, { type: 'error', message: reason === 'oom' ? 'There wasn’t enough memory' : 'The editor stopped working', detail: 'Your map is kept as it was a moment ago.', buttons: ['Open it again', 'Close'], defaultId: 0, cancelId: 1, noLink: true })
      if (answer === 1) return app.quit()
    }
    window?.webContents.reload()
  })

  void window.loadURL(`${ORIGIN}/`)
}
