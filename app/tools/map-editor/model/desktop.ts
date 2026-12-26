import { isWindows } from '../../rust-files/plain-picker'

/** The newest version of the app, zipped. The Desktop app workflow puts it in every release under this name. */
export const DOWNLOAD = 'https://github.com/CarbonCommunity/Carbon.Documentation/releases/latest/download/Carbon-Map-Editor.zip'

/** What has a window of its own in the app. */
export type ToolId = 'home' | 'map-editor' | 'control-panel' | 'layout-designer' | 'asset-explorer' | 'profiler' | 'server-browser' | 'changelog'

/** A window or screen that can be shown in a tool. */
export interface ScreenSource {
  id: string
  name: string
  /** A small picture of it, as an address. */
  picture: string
}

/** A map file the app knows. */
export interface AppMap {
  id: string
  name: string
  /** The folder it is in. */
  folder: string
  /** When the file was written last (ms). */
  time: number
}

/** Why the app shouldn't restart now. Files: some are changed and not saved on the server. */
export type Waits = '' | 'busy' | 'shared' | 'files'

/** What a window tells about itself, as the app restarts all of them for a new version. */
export interface Work {
  /** Somebody is in the middle of something, so they get time to finish. */
  isInUse: boolean
  waits: Waits
}

/** A newer version of the app. */
export interface AppUpdate {
  version: string
  /** The one that runs now. */
  current: string
  /** Blocked: the app may not write into its own folder, as in Program Files. Moved: it was installed, and only the zip gets new versions. */
  state: 'loading' | 'ready' | 'blocked' | 'moved'
  /** How much is downloaded, from 0 to 1. */
  part: number
  /** Of the download, in bytes. 0 when it isn't known. */
  size: number
  /** What is new since the one that runs now, the newest version first. */
  news: { version: string; changes: string[] }[]
  /** Until the app restarts by itself (s). */
  left: number
  /** It was put in place before, and that didn't work. */
  hasFailed: boolean
  isLeaving: boolean
  /** Why it couldn't restart. */
  problem: string
  /** Of all windows together. */
  work: Work
}

/** Who signed in with Steam. No ID when they didn't, with what went wrong if anything did. */
export interface SignedIn {
  id: string | null
  problem?: string
}

/** Which of Rust's versions a map is tested with. */
export type TestBranch = 'public' | 'release' | 'staging'

/** How far testing the map in the game is. */
export interface MapTest {
  /** Loading: the server is downloaded or brought up to date. Carbon: that one is. On: Rust can join, and the map can be changed. */
  step: 'off' | 'loading' | 'carbon' | 'starting' | 'on' | 'changing' | 'stopping'
  /** Of the download, from 0 to 1. Null when it isn't known. */
  part: number | null
  branch: TestBranch
  /** The folder the servers are in. */
  home: string
  isInstalled: boolean
  /** Somebody is on the server. */
  isPlaying: boolean
  /** Where Rust can join. */
  address: string
  /** What the server takes, in MB. 0 until the map was changed once. */
  memory: number
  problem: string
}

/** The map itself goes to `/test/map?at=x,y,z` with a PUT, which starts the test or changes the map of the one that runs. */
export interface MapTests {
  onChange(listener: (test: MapTest) => void): void
  /** Finds out again what is installed. */
  look(): void
  setBranch(branch: TestBranch): void
  pickHome(): void
  install(): void
  remove(): void
  /** Takes the player somewhere (Unity space). */
  bring(at: number[]): void
  /** Also stops a download, which goes on from there the next time. */
  stop(): void
  showLog(): void
}

/** All the tools can ask of the Windows app. Its preload script puts it on the window. */
export interface DesktopApp {
  /** Opens a tool or brings its window up, at a place in it when there is a hash. */
  openTool(id: ToolId, hash?: string): void
  /** Opens a map in the Map Editor: a file, or the number of a recent one. */
  openMap(map: File | string): void
  /** Maps opened or saved in the app that are still where they were, the last one first. */
  recentMaps(): Promise<AppMap[]>
  tellWork(work: Work): void
  /** Called when a tool wants to show a window or screen. Null when nobody picks one. */
  onPickScreen(ask: (sources: ScreenSource[], pick: (id: string | null) => void) => void): void
  /** Called before the app restarts. Keeps what isn't saved, and gives whether nothing is lost by closing. */
  onKeep(keep: () => Promise<boolean>): void
  /** Called when there is a newer version, and with every step of its download. Null when the download failed. */
  onUpdate(listener: (update: AppUpdate | null) => void): void
  checkForUpdate(): void
  restart(): void
  /** Called for maps opened from outside, by a double click or from the list of the taskbar. Also for one that came before this was called. */
  onOpen(listener: (id: string, name: string) => void): void
  /** Puts a file on the list of the taskbar. */
  noteFile(file: File): void
  /** Opens Steam in the user's browser and waits for its answer. Asking again ends the wait before. */
  signIn(): Promise<SignedIn>
  cancelSignIn(): void
  /** Asks Steam who somebody is, for a game server. The state is what the server wants to see in it. Null when they closed the window. */
  confirmSteam(state: string): Promise<string | null>
  /** The name on a public Steam profile, or null when Steam doesn't say. */
  steamName(id: string): Promise<string | null>
  /** How far something is, from 0 to 1, for the button in the taskbar. Null when nothing is going on. */
  setProgress(part: number | null): void
  readonly test: MapTests
}

/** Null on the site. */
export const desktopApp = () => (window as { desktop?: DesktopApp }).desktop ?? null

/** Whether to offer the app: it is for Windows, and whoever is in it has it already. */
export const canDownload = () => isWindows() && !desktopApp()
