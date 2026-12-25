import { isWindows } from '../../rust-files/plain-picker'

/** The newest version of the app, zipped. The Desktop app workflow puts it in every release under this name. */
export const DOWNLOAD = 'https://github.com/CarbonCommunity/Carbon.Documentation/releases/latest/download/Carbon-Map-Editor.zip'

/** A newer version of the app. */
export interface AppUpdate {
  version: string
  /** The one that runs now. */
  current: string
  /** Blocked: the app may not write into its own folder, as in Program Files. */
  state: 'loading' | 'ready' | 'blocked'
  /** How much is downloaded, from 0 to 1. */
  part: number
  /** Of the download, in bytes. 0 when it isn't known. */
  size: number
  /** What is new since the one that runs now, the newest version first. */
  news: { version: string; changes: string[] }[]
}

/** All the editor can ask of the Windows app. Its preload script puts it on the window. */
export interface DesktopApp {
  /** Called when there is a newer version, and with every step of its download. Null when the download failed. */
  onUpdate(listener: (update: AppUpdate | null) => void): void
  checkForUpdate(): void
  restart(): void
  /** Called for maps opened from outside, by a double click or from the list of the taskbar. Also for one that came before this was called. */
  onOpen(listener: (id: string, name: string) => void): void
  /** Puts a file on the list of the taskbar. */
  noteFile(file: File): void
  /** How far something is, from 0 to 1, for the button in the taskbar. Null when nothing is going on. */
  setProgress(part: number | null): void
}

/** Null on the site. */
export const desktopApp = () => (window as { desktop?: DesktopApp }).desktop ?? null

/** Whether to offer the app: it is for Windows, and whoever is in it has it already. */
export const canDownload = () => isWindows() && !desktopApp()
