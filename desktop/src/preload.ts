import { contextBridge, ipcRenderer } from 'electron'

/** All the page can ask of the app. */
const desktop = {
  /** Called when a newer version is downloaded, with its number. */
  onUpdate: (listener: (version: string) => void) => void ipcRenderer.on('update-ready', (_event, version: string) => listener(version)),
  checkForUpdate: () => ipcRenderer.send('check-for-update'),
  restart: () => ipcRenderer.send('restart'),
}

export type Desktop = typeof desktop

contextBridge.exposeInMainWorld('desktop', desktop)
