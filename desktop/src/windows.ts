import { join } from 'node:path'
import { app, BrowserWindow, dialog, type IpcMainEvent, type IpcMainInvokeEvent, shell } from 'electron'
import type { ToolId } from '../../app/tools/map-editor/model/desktop'
import { ORIGIN } from './files'
import { memoryArgument } from './memory'
import { lastPlace, rememberPlace } from './place'
import { addTextMenu } from './text-menu'

/**
 * Every tool has a window of its own, and there is one of each: two Map Editors would write over each other's map. Tools have the same
 * addresses as on the site, so links between them work in both.
 */
const SITE = 'https://carbonmod.gg'

interface Tool {
  path: string
  title: string
  size: { width: number; height: number }
  /** Fills the screen the first time. */
  isLarge: boolean
  /** Asked before the window closes on work that isn't saved. */
  unsaved: string
  crashed: string
}

const TOOLS: Record<ToolId, Tool> = {
  home: { path: '/', title: 'Carbon Suite', size: { width: 1180, height: 820 }, isLarge: false, unsaved: '', crashed: '' },
  'map-editor': { path: '/tools/map-editor/', title: 'Map Editor', size: { width: 1600, height: 1000 }, isLarge: true, unsaved: 'The newest changes to your map aren’t saved yet.', crashed: 'Your map is kept as it was a moment ago.' },
  'control-panel': { path: '/tools/control-panel/', title: 'Control Panel', size: { width: 1440, height: 900 }, isLarge: false, unsaved: 'Some files you changed aren’t saved on the server yet.', crashed: 'Your servers are still in the list.' },
  'layout-designer': { path: '/tools/layout-designer/', title: 'Layout Designer', size: { width: 1600, height: 960 }, isLarge: true, unsaved: '', crashed: 'Your layouts are saved.' },
  'asset-explorer': { path: '/tools/asset-explorer/', title: 'Asset Explorer', size: { width: 1440, height: 900 }, isLarge: false, unsaved: '', crashed: '' },
  profiler: { path: '/tools/profiler-panel/', title: 'Profiler', size: { width: 1280, height: 860 }, isLarge: false, unsaved: '', crashed: '' },
  'server-browser': { path: '/tools/server-browser/', title: 'Server Browser', size: { width: 1280, height: 860 }, isLarge: false, unsaved: '', crashed: '' },
  changelog: { path: '/tools/changelog-generator/', title: 'Changelog Generator', size: { width: 1280, height: 860 }, isLarge: false, unsaved: '', crashed: 'Your draft is saved.' },
}
const IDS = Object.keys(TOOLS) as ToolId[]
export const isTool = (x: unknown): x is ToolId => typeof x === 'string' && Object.hasOwn(TOOLS, x)

const windows = new Map<ToolId, BrowserWindow>()

interface Listeners {
  /** The page of a tool is gone, or starts over. */
  onLeave(id: ToolId): void
  onClosed(id: ToolId): void
  /** Somebody decided to keep a window with unsaved work open. */
  onStay(): void
}
let listeners: Listeners

export const startWindows = (all: Listeners) => (listeners = all)

export const windowOf = (id: ToolId) => windows.get(id) ?? null
export const openTools = () => IDS.filter((x) => windows.has(x))
export const senderOf = (event: IpcMainEvent | IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender)

export function tellAll(channel: string, ...values: unknown[]) {
  for (const window of windows.values()) window.webContents.send(channel, ...values)
}

export function bringUp(window: BrowserWindow | null) {
  if (window?.isMinimized()) window.restore()
  window?.focus()
}

/** Opens a tool or brings its window up. The hash says where in the tool, as `#/demo/overview` does in the Control Panel. */
export function openTool(id: ToolId, hash = '') {
  const known = windows.get(id)
  const address = ORIGIN + TOOLS[id].path + hash
  if (!known) return create(id, address)
  bringUp(known)
  // A recording for the Profiler is only looked for when it starts.
  if (id === 'profiler' && !hash) known.webContents.reload()
  // The same address again would load the page anew, and drop its connections.
  else if (hash && known.webContents.getURL() !== address) void known.loadURL(address)
  return known
}

/** Links lead to another tool of the app, or to the site in the user's own browser. */
function follow(url: string) {
  if (url.startsWith(`${ORIGIN}/`)) {
    const { pathname, search, hash } = new URL(url)
    const id = IDS.find((x) => TOOLS[x].path === pathname)
    if (id) openTool(id, hash)
    else void shell.openExternal(SITE + pathname + search + hash)
  } else if (url.startsWith('https://')) void shell.openExternal(url)
}

function create(id: ToolId, address: string) {
  const tool = TOOLS[id]
  const place = lastPlace(id)
  const window = new BrowserWindow({
    ...(place?.bounds ?? tool.size),
    // The Layout Designer needs 900 inside of the window.
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: '#141312',
    title: tool.title,
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, additionalArguments: [memoryArgument()] },
  })
  windows.set(id, window)
  const { webContents } = window
  window.once('ready-to-show', () => {
    if (place?.isMaximized ?? tool.isLarge) window.maximize()
    window.show()
  })
  window.on('close', () => rememberPlace(id, window))
  window.on('closed', () => {
    windows.delete(id)
    listeners.onClosed(id)
  })

  webContents.setWindowOpenHandler(({ url }) => {
    follow(url)
    return { action: 'deny' }
  })
  webContents.on('will-navigate', (event) => {
    event.preventDefault()
    follow(event.url)
  })

  addTextMenu(window)

  // A browser asks by itself when a page holds unsaved work. Electron would just not close.
  webContents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(window, { type: 'warning', message: 'Close without saving?', detail: tool.unsaved, buttons: ['Close', 'Stay'], defaultId: 1, cancelId: 1, noLink: true })
    if (answer === 0) event.preventDefault()
    else listeners.onStay()
  })
  if (!app.isPackaged) webContents.on('before-input-event', (_event, { type, key }) => type === 'keyDown' && key === 'F12' && webContents.toggleDevTools())

  webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => isMainFrame && !isSameDocument && listeners.onLeave(id))
  // What someone works on is kept on this computer, so starting over brings it back. Not again and again.
  let crashedAt = 0
  webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || reason === 'killed') return
    const isAgain = Date.now() - crashedAt < 60_000
    crashedAt = Date.now()
    if (isAgain) {
      const answer = dialog.showMessageBoxSync(window, { type: 'error', message: reason === 'oom' ? 'There wasn’t enough memory' : `${tool.title} stopped working`, detail: tool.crashed, buttons: ['Open it again', 'Close'], defaultId: 0, cancelId: 1, noLink: true })
      if (answer === 1) return window.destroy()
    }
    webContents.reload()
  })

  void window.loadURL(address)
  return window
}
