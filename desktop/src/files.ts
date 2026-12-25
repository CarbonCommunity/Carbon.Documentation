import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { app, net, type Session } from 'electron'
import { serveMap } from './maps'
import { readSkin } from './skins'
import { getSkin, hasTool } from './steamcmd'
import { browse } from './workshop'

export const ORIGIN = 'app://editor'
const ITEMS = 'https://api.carbonmod.gg/meta/rust/items.json'
const ICON = /^https:\/\/cdn\.carbonmod\.gg\/items\/([\w.-]+\.png)$/

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: blob:",
  "img-src 'self' data: blob: https://cdn.carbonmod.gg https://images.steamusercontent.com",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob: https://carbonmod.gg https://api.carbonmod.gg https://cdn.carbonmod.gg wss://panel.carbon-relay.workers.dev https://panel.carbon-relay.workers.dev",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
].join('; ')

const reply = (body: Uint8Array, type: string) => new Response(body as BodyInit, { headers: { 'Content-Type': type, 'Content-Security-Policy': POLICY, 'Access-Control-Allow-Origin': '*' } })

/** Serves the page out of the app, and keeps what it gets from the internet for when there is none. */
export function serveFiles(session: Session, dist: string) {
  const page = join(dist, 'page')
  session.protocol.handle('app', async (request) => {
    const { host, pathname, searchParams } = new URL(request.url)
    if (host === 'editor' && pathname.startsWith('/files/')) return serveMap(pathname.slice('/files/'.length), request)
    if (host === 'editor' && pathname.startsWith('/skins/')) {
      const file = await readSkin(pathname.slice('/skins/'.length))
      return file ? reply(file, TYPES[extname(pathname)] ?? 'text/plain; charset=utf-8') : new Response(null, { status: 404 })
    }
    if (host === 'editor' && pathname.startsWith('/workshop/')) return serveWorkshop(request.method, pathname.slice('/workshop/'.length), searchParams)
    const path = normalize(join(page, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)))
    if (host !== 'editor' || !path.startsWith(page + sep)) return new Response(null, { status: 404 })
    try {
      return reply(await readFile(path), TYPES[extname(path)] ?? 'application/octet-stream')
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  const kept = join(app.getPath('userData'), 'kept')
  session.protocol.handle('https', async (request) => {
    if (request.url === ITEMS) {
      // The newest list, then the one from last time, then the one the app came with.
      const path = join(kept, 'items.json')
      const list = (await download(request.url, path)) ?? (await readFile(path).catch(() => readFile(join(dist, 'items.json'))))
      return reply(list, 'application/json')
    }
    const icon = ICON.exec(request.url)?.[1]
    if (icon) {
      const path = join(kept, 'items', icon)
      const picture = (await readFile(path).catch(() => null)) ?? (await download(request.url, path))
      return picture ? reply(picture, 'image/png') : new Response(null, { status: 504 })
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true })
  })
}

/** What the page can have from Steam's Workshop: the list of skins, and a skin put on this computer. */
async function serveWorkshop(method: string, what: string, asked: URLSearchParams) {
  if (what === 'tool') return new Response(null, { status: (await hasTool()) ? 204 : 404 })
  const [, id] = /^skins\/(\d{1,20})$/.exec(what) ?? []
  if (id && method === 'POST') {
    const problem = await getSkin(id)
    return new Response(problem, { status: problem ? 502 : 204 })
  }
  if (what !== 'list') return new Response(null, { status: 404 })
  try {
    return Response.json(await browse(asked))
  } catch (ex) {
    return new Response(ex instanceof Error ? ex.message : String(ex), { status: 502 })
  }
}

/** Null when there is no internet, or no answer worth keeping. */
async function download(url: string, path: string) {
  try {
    const response = await net.fetch(url, { bypassCustomProtocolHandlers: true, signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (path.endsWith('.json')) JSON.parse(new TextDecoder().decode(bytes))
    void keep(path, bytes)
    return bytes
  } catch {
    return null
  }
}

let count = 0
/** Under another name first, so a file is never there by half. */
async function keep(path: string, bytes: Uint8Array) {
  try {
    const part = `${path}.${++count}.part`
    await mkdir(dirname(path), { recursive: true })
    await writeFile(part, bytes)
    await rename(part, path)
  } catch {
    // Then it is downloaded again next time.
  }
}
