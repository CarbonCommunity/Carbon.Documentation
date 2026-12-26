import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { ownSkins } from './steamcmd'

/** Rust's number at Steam. */
export const RUST = '252490'
/** What the page may ask for: a file of a skin, by the skin's number. */
const FILE = /^(\d{1,20})\/([\w-][\w.-]*\.(?:png|jpe?g|txt))$/i
const FOLDER = /"path"\s+"([^"]+)"/g

const run = promisify(execFile)

/** Where Steam is, which it tells in the registry. */
async function steam() {
  const { stdout } = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }).catch(() => ({ stdout: '' }))
  return /SteamPath\s+REG_SZ\s+(.+)/.exec(stdout)?.[1].trim() ?? join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Steam')
}

/** Everywhere Steam keeps games. */
async function libraries() {
  const own = await steam()
  const list = await readFile(join(own, 'steamapps', 'libraryfolders.vdf'), 'utf8').catch(() => '')
  return [...new Set([own, ...[...list.matchAll(FOLDER)].map((x) => x[1].replaceAll('\\\\', '\\'))])]
}

/** Where Steam put a game, or null. */
export async function findGame(id: string) {
  for (const library of await libraries()) {
    const about = await readFile(join(library, 'steamapps', `appmanifest_${id}.acf`), 'utf8').catch(() => '')
    const name = /"installdir"\s+"([^"]+)"/.exec(about)?.[1]
    if (name) return join(library, 'steamapps', 'common', name)
  }
  return null
}

/** The folders with Rust's skins. */
async function find() {
  const found = await Promise.all((await libraries()).map(async (library) => {
    const folder = join(library, 'steamapps', 'workshop', 'content', RUST)
    return (await readdir(folder).catch(() => [])).length ? [folder] : []
  }))
  return found.flat()
}

let folders: Promise<string[]> | null = null

/** A file of a skin. Null when it isn't there. */
export async function readSkin(name: string): Promise<Uint8Array | null> {
  folders ??= find()
  const all = await folders
  // Steam may get the first one while the app is open.
  if (!all.length) folders = null
  const [, id, file] = FILE.exec(name) ?? []
  if (!id) return null
  for (const folder of [...all, ownSkins()]) {
    const bytes = await readFile(join(folder, id, file)).catch(() => null)
    if (bytes) return bytes
  }
  return null
}
