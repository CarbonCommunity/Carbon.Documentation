import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppUpdate, DesktopApp } from '../../app/tools/map-editor/model/desktop'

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
}

contextBridge.exposeInMainWorld('desktop', desktop)
