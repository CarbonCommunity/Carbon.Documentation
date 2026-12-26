import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppUpdate, DesktopApp, MapTest } from '../../app/tools/map-editor/model/desktop'

const desktop: DesktopApp = {
  onUpdate: (listener) => {
    ipcRenderer.on('update', (_event, update: AppUpdate | null) => listener(update))
    // It may have been found before the page was there.
    ipcRenderer.send('watch-update')
  },
  checkForUpdate: () => ipcRenderer.send('check-for-update'),
  restart: () => ipcRenderer.send('restart'),
  onOpen: (listener) => {
    ipcRenderer.on('open-map', (_event, id: string, name: string) => listener(id, name))
    ipcRenderer.send('can-open-maps')
  },
  noteFile: (file) => ipcRenderer.send('note-map', webUtils.getPathForFile(file)),
  signIn: () => ipcRenderer.invoke('steam-sign-in'),
  cancelSignIn: () => ipcRenderer.send('steam-cancel'),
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
}

contextBridge.exposeInMainWorld('desktop', desktop)
