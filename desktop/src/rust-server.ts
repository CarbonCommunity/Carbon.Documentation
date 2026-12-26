import { type ChildProcess, spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { createWriteStream } from 'node:fs'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { TestBranch } from '../../app/tools/map-editor/model/desktop'
import { net } from 'electron'
import { unzip } from './portable'
import { runTool } from './steamcmd'

/** Rust's server at Steam, which gives it to everybody. */
const SERVER = '258550'
/** What Steam calls them. Only the servers with Rust's new engine can change their map while someone plays. */
const BRANCHES: Record<TestBranch, string> = { public: 'new-engine', release: 'new-engine-release', staging: 'new-engine-staging' }
/** Carbon's builds for those servers. It reads what the editor puts on a map for it, like wires, loot and zones. */
const CARBON = 'https://github.com/CarbonCommunity/Carbon/releases/download'
const CARBON_TAGS: Record<TestBranch, string> = { public: 'edge_ferrite_build', release: 'release_ferrite_build', staging: 'staging_ferrite_build' }
/** All of these builds come in this kind. */
const CARBON_FILE = 'Carbon.Windows.Minimal'
/** Which one is in place, beside it. */
const CARBON_VERSION = 'map-editor-version.txt'
/** How long the players get to be told (ms). */
const GOODBYE = 4000
const MOD = 'MapTest.dll'
/** Steam says nothing for a while when it puts big files in place (ms). */
const PATIENCE = 10 * 60_000
/** `Update state (0x61) downloading, progress: 12.34 (123 / 456)` */
const PROGRESS = /Update state \(0x\w+\) (\w+).*progress: ([\d.]+)/

/** What the mod says, see `server-mod/Talk.cs`. */
export interface News {
  state: 'started' | 'joined' | 'left' | 'changing' | 'changed' | 'refused' | 'broken' | 'ended' | 'making' | 'made'
  url?: string
  memory?: number
  problem?: string
  /** What the generator does, and how much of it is done, from 0 to 1. */
  text?: string
  part?: number
  /** There is a new `live.bin` in the plan's folder. */
  hasPicture?: boolean
}

export const isBranch = (x: unknown): x is TestBranch => typeof x === 'string' && x in BRANCHES

/** The mod that changes and makes maps. */
export async function readMod() {
  const mod = await readFile(join(import.meta.dirname, MOD)).catch(() => null)
  if (!mod) throw new Error('This build of the app has no mod for the server. See “Testing a map in the game” in desktop/README.md.')
  return mod
}

const folderOf = (home: string, branch: TestBranch) => join(home, branch)
const has = (path: string) => access(path).then(() => true, () => false)
const about = (home: string, branch: TestBranch) => readFile(join(folderOf(home, branch), 'steamapps', `appmanifest_${SERVER}.acf`), 'utf8').catch(() => '')

/** Whether all of it is there. Steam marks a download that isn't done. */
export const isInstalled = async (home: string, branch: TestBranch) => /"StateFlags"\s+"4"/.test(await about(home, branch)) && has(join(folderOf(home, branch), 'RustDedicated.exe'))

/** Downloads the server, or only what is new. Goes on where it was stopped. */
export async function installServer(home: string, branch: TestBranch, onProgress: (part: number, isChecking: boolean) => void, signal: AbortSignal) {
  const folder = folderOf(home, branch)
  await mkdir(folder, { recursive: true })
  let problem = ''
  const onLine = (line: string) => {
    const [, what, percent] = PROGRESS.exec(line) ?? []
    if (what) onProgress(Number(percent) / 100, what !== 'downloading')
    if (/^(ERROR|Error)!/.test(line.trim())) problem = line.trim()
  }
  await runTool(['+force_install_dir', folder, '+login', 'anonymous', '+app_update', SERVER, '-beta', BRANCHES[branch], '+quit'], { onLine, signal, silence: PATIENCE })
  if (signal.aborted) return
  if (/disk/i.test(problem)) throw new Error('There isn’t enough room on the disk for the server.')
  if (problem || !(await isInstalled(home, branch))) throw new Error(`Steam didn’t give the server. ${problem || 'Is there internet?'}`)
}

const carbonOf = (home: string, branch: TestBranch) => join(folderOf(home, branch), 'carbon')
export const hasCarbon = (home: string, branch: TestBranch) => has(join(carbonOf(home, branch), CARBON_VERSION))

/** Puts Carbon into the server, or a newer one if there is one. Its settings and plugins stay. */
export async function installCarbon(home: string, branch: TestBranch, signal: AbortSignal) {
  const load = async (file: string) => {
    const response = await net.fetch(`${CARBON}/${CARBON_TAGS[branch]}/${file}`, { signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`Carbon couldn’t be downloaded: GitHub answered ${response.status}.`)
    return response
  }
  const { InformationalVersion: newest } = (await (await load(`${CARBON_FILE}.info`)).json()) as { InformationalVersion: string }
  const [folder, carbon] = [folderOf(home, branch), carbonOf(home, branch)]
  const note = join(carbon, CARBON_VERSION)
  if ((await readFile(note, 'utf8').catch(() => '')) === newest) return
  const zip = join(folder, 'carbon.zip')
  try {
    await writeFile(zip, Buffer.from(await (await load(`${CARBON_FILE}.Ferrite.zip`)).arrayBuffer()))
    // One that is only half there doesn't count.
    await rm(note, { force: true })
    await rm(join(carbon, 'managed'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    await unzip(zip, folder)
    await writeFile(note, newest)
  } finally {
    await rm(zip, { force: true })
  }
}

export const removeServer = (home: string, branch: TestBranch) => rm(folderOf(home, branch), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })

const canBind = (port: number, address: string) => new Promise<boolean>((resolve) => {
  const socket = createSocket('udp4')
  socket.once('error', () => resolve(false))
  socket.bind(port, address, () => socket.close(() => resolve(true)))
})
/** Whether nothing else on this computer uses a port. Windows calls one free at a single address while something has it at all of them, and the other way around. */
const isFree = async (port: number) => (await canBind(port, '127.0.0.1')) && (await canBind(port, '0.0.0.0'))

/** The usual one is best: after a restart Rust can join again by itself then. */
export async function freePort(from: number) {
  for (let port = from; port < from + 100; port += 2) if ((await isFree(port)) && (await isFree(port + 1))) return port
  throw new Error('All ports for the server are in use.')
}

/** A server that only this computer can reach. It ends with the app. */
export class RustServer {
  private child: ChildProcess | null = null
  private onGoodbye: (() => void) | null = null

  /** @param identity The server's own folder. All of it is made anew each time. */
  constructor(private readonly home: string, private readonly branch: TestBranch, private readonly identity: string, private readonly onNews: (news: News) => void, private readonly onEnd: (isPortTaken: boolean) => void) {}

  /** @param settings On top of what every server here has. */
  async start(settings: Record<string, string | number>, port: number, mod: Uint8Array, log: string, env: Record<string, string> = {}) {
    const folder = folderOf(this.home, this.branch)
    await this.clear()
    await mkdir(join(folder, 'HarmonyMods'), { recursive: true })
    // Another server may run with it already.
    const path = join(folder, 'HarmonyMods', MOD)
    if (!(await readFile(path).catch(() => null))?.equals(mod)) await writeFile(path, mod)
    // No phones either. Among the arguments the minus gets lost.
    const config = join(folder, 'server', this.identity, 'cfg')
    await mkdir(config, { recursive: true })
    await writeFile(join(config, 'server.cfg'), 'app.port "-1"\n')
    const values = {
      'server.ip': '127.0.0.1', 'server.port': port, 'server.queryport': port + 1, 'server.identity': this.identity, 'server.hostname': 'Map test', 'server.maxplayers': 5,
      'server.level': 'Procedural Map',
      // The map is only for this computer.
      'server.autouploadmap': 0, 'server.autouploadmapimages': 0, ...settings,
    }
    // Working out what players can see of each other takes longer than all the rest of the start.
    const args = ['-batchmode', '-nographics', '-noconsole', '-disable-server-occlusion', '-parent-pid', String(process.pid), ...Object.entries(values).flatMap(([name, value]) => [`+${name}`, String(value)])]
    const child = spawn(join(folder, 'RustDedicated.exe'), args, { cwd: folder, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    const file = createWriteStream(log)
    let isPortTaken = false
    for (const stream of [child.stdout, child.stderr]) {
      createInterface(stream).on('line', (line) => {
        file.write(`${line}\n`)
        // Another server that started at the same time was faster.
        if (line.includes('InitGameServer failed')) isPortTaken = true
        if (!line.startsWith('@map ')) return
        const news = JSON.parse(line.slice(5)) as News
        if (news.state === 'ended') this.onGoodbye?.()
        // What it says while it ends is about nobody any more.
        else if (this.child === child) this.onNews(news)
      })
    }
    // It went away while something was sent.
    child.stdin.on('error', () => {})
    const end = () => {
      file.end()
      if (this.child !== child) return
      this.child = null
      this.onEnd(isPortTaken)
    }
    child.once('error', end)
    child.once('exit', end)
  }

  /** See `server-mod/Talk.cs`. */
  tell(order: { url?: string; file?: string; at?: number[] }) {
    this.child?.stdin?.write(`${JSON.stringify(order)}\n`)
  }

  /** Without telling `onEnd`. Whoever plays is told first that it is over. */
  async stop(hasPlayers: boolean) {
    const { child } = this
    if (!child) return
    const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    if (hasPlayers) {
      const said = new Promise<void>((resolve) => (this.onGoodbye = resolve))
      this.child = null
      child.stdin?.write('{"end":true}\n')
      await Promise.race([said, ended, new Promise((resolve) => setTimeout(resolve, GOODBYE))])
    }
    this.child = null
    child.kill()
    await ended
    await this.clear()
  }

  private clear = () => rm(join(folderOf(this.home, this.branch), 'server', this.identity), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
