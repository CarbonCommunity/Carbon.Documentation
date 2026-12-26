import { isWindows } from '../../rust-files/plain-picker'

/** The newest version of the app, zipped. The Desktop app workflow puts it in every release under this name. */
export const DOWNLOAD = 'https://github.com/CarbonCommunity/Carbon.Documentation/releases/latest/download/Carbon-Map-Editor.zip'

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
  /** Opens Steam in the user's browser and waits for its answer. Asking again ends the wait before. */
  signIn(): Promise<SignedIn>
  cancelSignIn(): void
  /** The name on a public Steam profile, or null when Steam doesn't say. */
  steamName(id: string): Promise<string | null>
  /** How far something is, from 0 to 1, for the button in the taskbar. Null when nothing is going on. */
  setProgress(part: number | null): void
  readonly test: MapTests
  /** Not in versions of the app before it could. */
  readonly maker?: MapMaker
}

/** Null on the site. */
export const desktopApp = () => (window as { desktop?: DesktopApp }).desktop ?? null

/** Whether to offer the app: it is for Windows, and whoever is in it has it already. */
export const canDownload = () => isWindows() && !desktopApp()
