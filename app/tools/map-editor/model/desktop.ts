import { isWindows } from '../../rust-files/plain-picker'

/** The newest version of the app, zipped. The Desktop app workflow puts it in every release under this name. */
export const DOWNLOAD = 'https://github.com/CarbonCommunity/Carbon.Documentation/releases/latest/download/Carbon-Map-Editor.zip'

/** Whether to offer the app: it is for Windows, and whoever is in it has it already. Its preload script sets `desktop`. */
export const canDownload = () => isWindows() && !('desktop' in window)
