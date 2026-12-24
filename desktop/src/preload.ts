import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DesktopApp } from '../../app/tools/map-editor/model/desktop'

const desktop: DesktopApp = {
  onUpdate: (listener) => void ipcRenderer.on('update-ready', (_event, version: string, isReady: boolean) => listener(version, isReady)),
  checkForUpdate: () => ipcRenderer.send('check-for-update'),
  restart: () => ipcRenderer.send('restart'),
  isOpening: () => ipcRenderer.sendSync('is-map-waiting') as boolean,
  onOpen: (listener) => {
    ipcRenderer.on('open-map', (_event, id: string, name: string) => listener(id, name))
    ipcRenderer.send('can-open-maps')
  },
  noteFile: (file) => ipcRenderer.send('note-map', webUtils.getPathForFile(file)),
  setProgress: (part) => ipcRenderer.send('progress', part),
}

contextBridge.exposeInMainWorld('desktop', desktop)
