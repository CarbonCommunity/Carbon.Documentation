import { execFile, spawn } from 'node:child_process'
import { access, mkdir, open, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, net } from 'electron'
import { RUST } from './skins'

/** Valve's own tool, which gets things of the Workshop without anyone signing in. It updates itself. */
const TOOL = 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip'
const DETAILS = 'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/'
/** How many skins one run of it is asked for. */
const MOST = 50
/** It says something all the time. After this long without a word it hangs (ms). */
const SILENCE = 90_000

const OFFLINE = 'Steam didn’t answer. Is there internet?'
const UNKNOWN = 'Steam has no Rust skin with this ID.'
const FAILED = 'Steam didn’t give this skin.'

const folder = () => join(app.getPath('userData'), 'steamcmd')
const tool = () => join(folder(), 'steamcmd.exe')
/** Where it puts the skins, the same way Steam does. */
export const ownSkins = () => join(folder(), 'steamapps', 'workshop', 'content', RUST)

const has = (path: string) => access(path).then(() => true, () => false)
export const hasTool = () => has(tool())

/** Resolves with what went wrong, or null. */
type Answer = Promise<string | null>
const asked = new Map<string, Answer>()
let next: { ids: string[]; answers: Promise<Map<string, string>> } | null = null
let line: Promise<unknown> = Promise.resolve()

/** Has Steam download a skin. Those asked for while it works on others go together in the next run. */
export function getSkin(id: string): Answer {
  const known = asked.get(id)
  if (known) return known
  if (!next || next.ids.length >= MOST) {
    const ids: string[] = []
    const answers = line.then(() => {
      if (next?.ids === ids) next = null
      return run(ids)
    })
    line = answers.catch(() => {})
    next = { ids, answers }
  }
  next.ids.push(id)
  const answer = next.answers.then((problems) => problems.get(id) ?? null, (ex) => (ex instanceof Error ? ex.message : String(ex))).finally(() => asked.delete(id))
  asked.set(id, answer)
  return answer
}

/** Has the tool do something once it is free, as two of them get in each other's way. `onLine` gets what it says. Gives its code, null when it was stopped. */
export function runTool(args: string[], { onLine, signal, silence }: Watched = {}) {
  const answer = line.then(async () => {
    if (signal?.aborted) return null
    if (!(await hasTool())) await install()
    // The first run may only update the tool, and says so with this code.
    let code: number | null = 7
    for (let i = 0; i < 3 && code === 7; i++) code = await watch(tool(), args, { onLine, signal, silence })
    return code
  })
  line = answer.catch(() => {})
  return answer
}

/** Gives what went wrong, by skin. */
async function run(ids: string[]) {
  const problems = new Map<string, string>()
  const real = await rustSkins(ids)
  for (const id of ids) if (!real.has(id)) problems.set(id, UNKNOWN)
  let missing = [...real]
  if (!missing.length) return problems
  if (!(await hasTool())) await install()
  // The first run may only update the tool, and says so with this code.
  for (let i = 0, code: number | null = 7; i < 3 && code === 7 && missing.length; i++) {
    code = await start(['+login', 'anonymous', ...missing.flatMap((id) => ['+workshop_download_item', RUST, id]), '+quit'])
    const there = await Promise.all(missing.map((id) => has(join(ownSkins(), id, 'manifest.txt'))))
    missing = missing.filter((_id, k) => !there[k])
  }
  for (const id of missing) problems.set(id, FAILED)
  return problems
}

/** Those of these numbers that are something for Rust. The Workshop has everything for every game. */
async function rustSkins(ids: string[]) {
  const body = new URLSearchParams({ itemcount: String(ids.length) })
  ids.forEach((id, i) => body.set(`publishedfileids[${i}]`, id))
  const response = await net.fetch(DETAILS, { method: 'POST', body, credentials: 'omit', signal: AbortSignal.timeout(20_000), bypassCustomProtocolHandlers: true }).catch(() => null)
  if (!response?.ok) throw new Error(OFFLINE)
  const { response: { publishedfiledetails: all = [] } } = (await response.json()) as { response: { publishedfiledetails?: { publishedfileid: string; result: number; consumer_app_id?: number }[] } }
  return new Set(all.flatMap((x) => (x.result === 1 && String(x.consumer_app_id) === RUST ? [x.publishedfileid] : [])))
}

async function install() {
  const response = await net.fetch(TOOL, { credentials: 'omit', signal: AbortSignal.timeout(60_000), bypassCustomProtocolHandlers: true }).catch(() => null)
  if (!response?.ok) throw new Error(OFFLINE)
  await mkdir(folder(), { recursive: true })
  const zip = join(folder(), 'steamcmd.zip')
  await writeFile(zip, new Uint8Array(await response.arrayBuffer()))
  // Windows has had a tar that reads zip files since 2018.
  const code = await watch(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', folder()])
  await rm(zip, { force: true })
  if (code !== 0 || !(await hasTool())) throw new Error('Steam’s download tool couldn’t be unpacked.')
}

const start = (args: string[]) => watch(tool(), args)

interface Watched {
  onLine?: (line: string) => void
  signal?: AbortSignal
  silence?: number
}

/** Gives every new line of a file. Through a pipe the tool says nothing about how far a download is, but it logs that. The answer reads the rest and ends it. */
function follow(path: string, onLine: (line: string) => void) {
  const size = () => stat(path).then((x) => x.size, () => 0)
  let begun = ''
  let at = size()
  const read = async (from: number) => {
    const to = await size()
    if (to <= from) return to
    const file = await open(path)
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(to - from), 0, to - from, from)
      const lines = (begun + buffer.toString('utf8', 0, bytesRead)).split(/\r?\n/)
      begun = lines.pop()!
      // They begin with the time.
      for (const line of lines) onLine(line.replace(/^\[[^\]]*\] ?/, ''))
      return from + bytesRead
    } finally {
      await file.close()
    }
  }
  const next = () => (at = at.then((from) => read(from).catch(() => from)))
  const timer = setInterval(next, 500)
  return async () => {
    clearInterval(timer)
    await next()
  }
}

/** Resolves with the code a program ends with, null when it had to be stopped. */
function watch(path: string, args: string[], { onLine, signal, silence = SILENCE }: Watched = {}) {
  return new Promise<number | null>((resolve, reject) => {
    const child = spawn(path, args, { cwd: folder(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let timer: NodeJS.Timeout
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => kill(), silence)
    }
    wait()
    // After it updated itself it goes on in processes of its own, which don't end with this one.
    const kill = () => void execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {})
    signal?.addEventListener('abort', kill, { once: true })
    const unfollow = onLine && follow(join(folder(), 'logs', 'console_log.txt'), (line) => (wait(), onLine(line)))
    child.stdout.on('data', wait)
    child.stderr.on('data', wait)
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', kill)
      return unfollow?.()
    }
    child.on('error', (ex) => {
      void done()
      reject(ex)
    })
    child.on('exit', (code) => void Promise.resolve(done()).then(() => resolve(code)))
  })
}
