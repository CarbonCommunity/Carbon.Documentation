import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppUpdate, DesktopApp, MapMaking, MapTest, ScreenSource } from '../../app/tools/map-editor/model/desktop'

/** Put there by memory.ts. */
const [all = 0, graphics = 0] = (process.argv.find((x) => x.startsWith('--memory='))?.slice('--memory='.length) ?? '').split(',').map(Number)

const desktop: DesktopApp = {
  memory: { all, graphics },
  openTool: (id, hash) => ipcRenderer.send('open-tool', id, hash),
  openMap: (map) => (typeof map === 'string' ? ipcRenderer.send('open-recent-map', map) : ipcRenderer.send('open-map-file', webUtils.getPathForFile(map))),
  recentMaps: () => ipcRenderer.invoke('recent-maps'),
  tellWork: (work) => ipcRenderer.send('work', { isInUse: work.isInUse, waits: work.waits }),
  onPickScreen: (ask) => {
    ipcRenderer.removeAllListeners('pick-screen')
    ipcRenderer.on('pick-screen', (_event, round: number, sources: ScreenSource[]) => ask(sources, (id) => ipcRenderer.send('screen-picked', round, id)))
  },
  onKeep: (keep) => {
    ipcRenderer.removeAllListeners('keep')
    ipcRenderer.on('keep', (_event, round: number) => void keep().catch(() => false).then((isKept) => ipcRenderer.send('kept', round, isKept)))
  },
  onUpdate: (listener) => {
    ipcRenderer.on('update', (_event, update: AppUpdate | null) => listener(update))
    // It may have been found before the page was there.
    ipcRenderer.send('watch-update')
  },
  checkForUpdate: (isAsked) => ipcRenderer.send('check-for-update', isAsked),
  update: () => ipcRenderer.send('update-app'),
  setAutomatic: (isAutomatic) => ipcRenderer.send('update-automatic', isAutomatic),
  postpone: () => ipcRenderer.send('postpone'),
  restart: () => ipcRenderer.send('restart'),
  onOpen: (listener) => {
    ipcRenderer.on('open-map', (_event, id: string, name: string) => listener(id, name))
    ipcRenderer.send('can-open-maps')
  },
  noteFile: (file) => ipcRenderer.send('note-map', webUtils.getPathForFile(file)),
  signIn: () => ipcRenderer.invoke('steam-sign-in'),
  cancelSignIn: () => ipcRenderer.send('steam-cancel'),
  confirmSteam: (state) => ipcRenderer.invoke('steam-confirm', state),
  steamName: (id) => ipcRenderer.invoke('steam-name', id),
  setProgress: (part) => ipcRenderer.send('progress', part),
  test: {
    onChange: (listener) => {
      ipcRenderer.removeAllListeners('test')
      ipcRenderer.on('test', (_event, test: MapTest) => listener(test))
      ipcRenderer.send('test-watch')
    },
    look: () => ipcRenderer.send('test-watch'),
    setBranch: (branch) => ipcRenderer.send('test-branch', branch),
    pickHome: () => ipcRenderer.send('test-home'),
    install: () => ipcRenderer.send('test-install'),
    remove: () => ipcRenderer.send('test-remove'),
    bring: (at) => ipcRenderer.send('test-bring', at),
    stop: () => ipcRenderer.send('test-stop'),
    showLog: () => ipcRenderer.send('test-log'),
  },
  maker: {
    onProgress: (listener) => {
      ipcRenderer.removeAllListeners('make')
      ipcRenderer.on('make', (_event, making: MapMaking) => listener(making))
    },
    stop: () => ipcRenderer.send('make-stop'),
    showLog: () => ipcRenderer.send('make-log'),
  },
}

contextBridge.exposeInMainWorld('desktop', desktop)
