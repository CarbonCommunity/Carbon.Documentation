import { isWindows } from '../../rust-files/plain-picker'

/** The newest version of the app, zipped. The Desktop app workflow puts it in every release under this name. */
export const DOWNLOAD = 'https://github.com/CarbonCommunity/Carbon.Documentation/releases/latest/download/Carbon-Map-Editor.zip'

/** All the editor can ask of the Windows app. Its preload script puts it on the window. */
export interface DesktopApp {
  /** Called when a newer version is downloaded, or when there is one that the app can't put in place itself. */
  onUpdate(listener: (version: string, isReady: boolean) => void): void
  checkForUpdate(): void
  restart(): void
  /** Whether it was started to open a map. Then the one from last time isn't wanted. */
  isOpening(): boolean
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
