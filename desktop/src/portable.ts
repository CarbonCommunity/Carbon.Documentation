import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { app, net } from 'electron'
// Electron's own fs takes app.asar for a folder, and can't delete or move it.
import * as files from 'original-fs'

/** Beside the app, so putting a new version in place is only renaming. */
const folder = dirname(process.execPath)
const work = join(folder, '.update')
const at = { zip: join(work, 'app.zip'), app: join(work, 'app'), next: join(work, 'next'), old: join(work, 'old'), ready: join(work, 'ready.json'), swapping: join(work, 'swapping') }
const EXE = 'Carbon Map Editor.exe'

/** The installer puts its uninstaller beside the app. Out of the zip there is none. */
export const isPortable = !existsSync(join(folder, `Uninstall ${EXE}`))

/** A new version is there, but the app may not write into its own folder. */
export class CantWrite extends Error {
  constructor(readonly version: string) {
    super(`The app can't change ${folder}`)
  }
}

export interface Release {
  version: string
  sha512: string
  /** Of the zip, in bytes. */
  size?: number
  /** What changed in this version and the ones before it, the newest first. */
  news?: { version: string; changes: string[] }[]
}

const { promises: fs } = files
const remove = (path: string) => fs.rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
const load = (url: string) => net.fetch(url, { bypassCustomProtocolHandlers: true, cache: 'no-store' })

/** Whether a is newer than b, both like 1.2.3. */
export function isNewer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return x![i]! > y![i]!
  return false
}

function readyVersion(): string | null {
  try {
    return JSON.parse(readFileSync(at.ready, 'utf8')).version
  } catch {
    return null
  }
}

let isClean = false
/** Clears what the last update left. One that is still being put in place gets the time to finish. */
async function clean() {
  if (isClean) return
  for (let i = 0; i < 40 && existsSync(at.swapping); i++) await new Promise((resolve) => setTimeout(resolve, 500))
  const ready = readyVersion()
  if (ready && isNewer(ready, app.getVersion())) for (const path of [at.next, at.old, at.zip, at.swapping]) await remove(path)
  else await remove(work)
  isClean = true
}

const releases = () => (JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { releases: string }).releases

/** The newest release. Null when this is it. */
export async function newest(): Promise<Release | null> {
  const answer = await load(`${releases()}/latest/download/latest-portable.json`)
  if (!answer.ok) throw new Error(`Looking for a new version: ${answer.status}`)
  const release = (await answer.json()) as Release
  return /^\d+\.\d+\.\d+$/.test(release.version) && isNewer(release.version, app.getVersion()) ? release : null
}

/** Downloads a release and unpacks it beside the app. After that it only has to be put in place. */
export async function prepare({ version, sha512, size }: Release, onPart: (part: number) => void) {
  await clean().catch(() => {})
  // Left from last time, when it couldn't be put in place.
  if (readyVersion() === version) return

  try {
    await remove(work)
    await fs.mkdir(at.app, { recursive: true })
  } catch {
    throw new CantWrite(version)
  }
  const response = await load(`${releases()}/download/map-editor-v${version}/Carbon-Map-Editor.zip`)
  if (!response.ok || !response.body) throw new Error(`Downloading ${version}: ${response.status}`)
  const all = size || Number(response.headers.get('content-length'))
  let loaded = 0
  const hash = createHash('sha512')
  const zip = await fs.open(at.zip, 'w')
  try {
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(part)
      await zip.write(part)
      if (all) onPart(Math.min(1, (loaded += part.length) / all))
    }
  } finally {
    await zip.close()
  }
  if (hash.digest('base64') !== sha512) {
    await remove(work)
    throw new Error(`The download of ${version} is damaged`)
  }
  await unzip(at.zip, at.app)
  for (const name of [EXE, 'resources/app.asar']) if (!files.existsSync(join(at.app, name))) throw new Error(`${version} came without ${basename(name)}`)
  await remove(at.zip)
  // Last: only a version that is all there counts as ready.
  await fs.writeFile(at.ready, JSON.stringify({ version }))
}

/** Windows has had a tar that reads zip files since 2018. */
export const unzip = promisify((zip: string, folder: string, done: (error: Error | null) => void) => {
  const tar = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', folder], { stdio: 'ignore', windowsHide: true })
  tar.on('error', done)
  tar.on('exit', (code) => done(code === 0 ? null : new Error(`Unpacking failed: ${code}`)))
})

/** Has the new version put itself in place once this one is closed. It runs as plain Node, without a window. */
export function putInPlace(isOpening: boolean) {
  const script = join(at.app, 'resources', 'app.asar', 'dist', 'swap.cjs')
  spawn(join(at.app, EXE), [script, folder, EXE, isOpening ? 'open' : 'close'], { cwd: app.getPath('temp'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: 'ignore', windowsHide: true }).unref()
}
