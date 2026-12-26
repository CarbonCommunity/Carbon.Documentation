import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'

/**
 * The app was only the Map Editor once, with a folder of its own in AppData. The first time Carbon Suite opens, it takes what is in there: maps that
 * are kept, servers, Rust's folder, settings. The old app can still be opened after that, but Rust's server and the skins moved over.
 */

/** Big, and only downloads. They move instead of being there twice. */
const MOVE = ['rust-server', 'steamcmd']
/** Made anew. */
const LEAVE = /cache|^blob_storage$|^lockfile$|^restart\.json$|^map-(test|make)$/i
/** Copied last, so whether it is there says if everything is. */
const LAST = 'Local Storage'

/** Gives false when the old app is open: its files can't be read then. */
export function takeOldData(from: string, to: string): boolean {
  if (existsSync(join(to, LAST)) || !existsSync(join(from, LAST))) return true
  if (existsSync(join(from, 'lockfile'))) return false
  mkdirSync(to, { recursive: true })
  const names = readdirSync(from).filter((x) => !LEAVE.test(x) && !MOVE.includes(x) && x !== LAST)
  for (const name of [...names, LAST]) {
    if (name === LAST) moveBig(from, to)
    cpSync(join(from, name), join(to, name), { recursive: true })
  }
  return true
}

function moveBig(from: string, to: string) {
  for (const name of MOVE) {
    if (!existsSync(join(from, name)) || existsSync(join(to, name))) continue
    try {
      renameSync(join(from, name), join(to, name))
    } catch {
      // It is in use. The app downloads it again when somebody needs it.
    }
  }
  // Where the servers are is kept with its whole path.
  const path = join(to, 'map-test.json')
  if (!existsSync(path) || !existsSync(join(to, MOVE[0]!))) return
  try {
    const test = JSON.parse(readFileSync(path, 'utf8')) as { home?: string }
    if (test.home === join(from, MOVE[0]!) || test.home?.startsWith(join(from, MOVE[0]!) + sep)) writeFileSync(path, JSON.stringify({ ...test, home: join(to, MOVE[0]!) }))
  } catch {
    // Then people pick the folder again.
  }
}
