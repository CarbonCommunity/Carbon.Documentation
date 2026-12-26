import { constants, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
// Electron's own fs takes .asar files for folders.
import { promises as fs } from 'original-fs'
import type { TestBranch } from '../../app/tools/map-editor/model/desktop'
import { isRelease } from './updates'

/**
 * Where Rust's servers are: in `rust-server` beside the app, where people find them. They used to be in AppData, and move over the next time the
 * app starts. Updates only touch what is part of the app, so they stay. Builds that aren't released still use AppData, as packing empties their folder.
 */

const BRANCHES: TestBranch[] = ['public', 'release', 'staging']
/** Copied at the same time. */
const AT_ONCE = 8
/** Left free on the disk (bytes). */
const SPARE = 2 * 1024 ** 3

const before = () => join(app.getPath('userData'), 'rust-server')
const beside = join(dirname(process.execPath), 'rust-server')
/** Null until it is known whether the app may write there. */
let home: string | null = null

/** A server that is still in AppData is used there. */
export const homeOf = (branch: TestBranch) => (existsSync(join(before(), branch)) ? before() : home ?? before())
/** Whether nobody picked this folder: it is only where servers were kept back then. */
export const isOldHome = (path: string) => [before(), join(app.getPath('appData'), 'Carbon Map Editor', 'rust-server')].includes(path)

const remove = (path: string) => fs.rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })

/** Finds out where new servers go. */
async function findHome() {
  if (!isRelease) return before()
  try {
    await fs.mkdir(beside, { recursive: true })
    await fs.access(beside, constants.W_OK)
    const file = join(beside, '.try')
    await fs.writeFile(file, '')
    await fs.rm(file)
    return beside
  } catch {
    // In Program Files, for one.
    return before()
  }
}

/** Moves the servers out of AppData. One that can't be moved stays, and is tried again the next time. */
export async function moveServers(onPart: (part: number) => void) {
  home = await findHome()
  if (home === before()) return
  for (const name of await fs.readdir(before()).catch(() => [] as string[])) if (name.endsWith('.moved')) await remove(join(before(), name)).catch(() => {})
  for (const branch of BRANCHES) {
    if (existsSync(join(before(), branch))) await move(join(before(), branch), join(home, branch), onPart).catch((ex) => console.error(`${branch} stays in AppData:`, ex))
  }
  // Only when nothing is left in it.
  await fs.rmdir(before()).catch(() => {})
}

async function move(from: string, to: string, onPart: (part: number) => void) {
  // It is only there under this name once all of it is. The app was closed before the old one was gone.
  if (!existsSync(to)) {
    try {
      return await fs.rename(from, to)
    } catch (ex) {
      if ((ex as NodeJS.ErrnoException).code !== 'EXDEV') throw ex
    }
    const half = `${to}.moving`
    try {
      await remove(half)
      await copy(from, half, onPart)
      await fs.rename(half, to)
    } catch (ex) {
      await remove(half).catch(() => {})
      throw ex
    }
  }
  // Fails while something in it runs. Then the copy goes again, and nothing changed.
  try {
    await fs.rename(from, `${from}.moved`)
  } catch (ex) {
    await remove(to).catch(() => {})
    throw ex
  }
  await remove(`${from}.moved`).catch(() => {})
}

/** Between disks. */
async function copy(from: string, to: string, onPart: (part: number) => void) {
  const files: { path: string; size: number }[] = []
  async function look(path: string) {
    await fs.mkdir(join(to, path), { recursive: true })
    for (const entry of await fs.readdir(join(from, path), { withFileTypes: true })) {
      const inner = join(path, entry.name)
      if (entry.isDirectory()) await look(inner)
      else if (entry.isFile()) files.push({ path: inner, size: (await fs.stat(join(from, inner))).size })
      else throw new Error(`${inner} is a link`)
    }
  }
  onPart(0)
  await look('')
  const all = files.reduce((sum, x) => sum + x.size, 0)
  const { bavail, bsize } = await fs.statfs(to)
  if (bavail * bsize < all + SPARE) throw new Error('There isn’t enough room on the disk')
  let done = 0
  let told = 0
  let next = 0
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < files.length) {
      const { path, size } = files[next++]!
      await fs.copyFile(join(from, path), join(to, path))
      done += size
      if (Date.now() - told > 200) onPart(((told = Date.now()), done / all))
    }
  }))
}
