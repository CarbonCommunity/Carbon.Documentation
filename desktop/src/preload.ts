import { contextBridge, ipcRenderer } from 'electron'

/** All the page can ask of the app. */
const desktop = {
  /** Called when a newer version is downloaded, or when there is one that the app can't put in place itself. */
  onUpdate: (listener: (version: string, isReady: boolean) => void) => void ipcRenderer.on('update-ready', (_event, version: string, isReady: boolean) => listener(version, isReady)),
  checkForUpdate: () => ipcRenderer.send('check-for-update'),
  restart: () => ipcRenderer.send('restart'),
}

export type Desktop = typeof desktop

contextBridge.exposeInMainWorld('desktop', desktop)
