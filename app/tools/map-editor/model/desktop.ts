import { isWindows } from '../../rust-files/plain-picker'

/** The newest version of Carbon Suite, zipped. The Carbon Suite workflow puts it in every release under this name. */
export const DOWNLOAD = 'https://github.com/CarbonCommunity/Carbon.Website/releases/latest/download/Carbon-Suite.zip'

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

/** Which version of the app runs, and whether there is a newer one. Nobody has to take it. */
export interface AppUpdate {
  /** The newest one known. */
  version: string
  /** The one that runs now. */
  current: string
  /** None: this is the newest. Blocked: the app may not write into its own folder, as in Program Files. */
  state: 'none' | 'available' | 'loading' | 'ready' | 'blocked'
  isChecking: boolean
  /** New versions are downloaded and put in place without asking. Off until somebody turns it on. */
  isAutomatic: boolean
  /** How much is downloaded, from 0 to 1. */
  part: number
  /** Of the download, in bytes. 0 when it isn't known. */
  size: number
  /** What is new since the one that runs now, the newest version first. */
  news: { version: string; changes: string[] }[]
  /** Until the app restarts by itself (s). It only does while nobody uses it. */
  left: number
  /** Somebody wants to restart later. The new version is put in place when the app closes. */
  isPostponed: boolean
  /** It was put in place before, and that didn't work. */
  hasFailed: boolean
  isLeaving: boolean
  /** Why it couldn't look, download or restart. */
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
  /** Moving: the servers go to the app's folder. Loading: the server is downloaded or brought up to date. Carbon: that one is. On: Rust can join, and the map can be changed. */
  step: 'off' | 'moving' | 'loading' | 'carbon' | 'starting' | 'on' | 'changing' | 'stopping'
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

/** What Rust does while it makes a map. */
export interface MapMaking {
  text: string
  /** From 0 to 1, null when it isn't known. */
  part: number | null
  /** `/make/live` has a new picture of the world, see `rust-live.ts`. */
  hasPicture?: boolean
}

/** The plan goes to `/make/map`, which answers with the map. See `rust-maker.ts`. */
export interface MapMaker {
  onProgress(listener: (making: MapMaking) => void): void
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
  /** Called at once, and whenever something about it changes. Null in an app that isn't a release. */
  onUpdate(listener: (update: AppUpdate | null) => void): void
  /** Asked: somebody pressed the button, so they get to know when it didn't work. */
  checkForUpdate(isAsked: boolean): void
  /** Downloads the newer version. */
  update(): void
  setAutomatic(isAutomatic: boolean): void
  /** Puts the downloaded version in place. */
  restart(): void
  postpone(): void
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
  /** In bytes, of the computer and of its best graphics card (0 when Windows doesn't say). Not in versions of the app before it could. */
  readonly memory?: { all: number; graphics: number }
  /** Not in versions of the app before it could. */
  readonly maker?: MapMaker
}

/** Null on the site. */
export const desktopApp = () => (window as { desktop?: DesktopApp }).desktop ?? null

/** Whether to offer the app: it is for Windows, and whoever is in it has it already. */
export const canDownload = () => isWindows() && !desktopApp()
