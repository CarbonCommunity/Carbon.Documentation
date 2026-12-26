import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { BrowserWindow, ipcMain, net, session, shell } from 'electron'
import type { SignedIn } from '../../app/tools/map-editor/model/desktop'
import { bringUp, senderOf } from './windows'

/**
 * Signs in with Steam in the user's own browser, where they often are already and can see that it is Steam. Steam sends the
 * browser back to an address on this computer that the app listens on until then.
 */
const LOGIN = 'https://steamcommunity.com/openid/login'
const NAMESPACE = 'http://specs.openid.net/auth/2.0'
const ANYONE = `${NAMESPACE}/identifier_select`
const MUST_BE_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle']
/** How long someone may take at Steam (ms). */
const PATIENCE = 15 * 60_000

let stop: (() => void) | null = null

export function startSteam() {
  ipcMain.handle('steam-sign-in', async (event) => {
    const answer = await signIn()
    if (answer.id) bringUp(senderOf(event))
    return answer
  })
  ipcMain.handle('steam-confirm', (event, state: unknown) => (typeof state === 'string' && /^[\w-]{20,100}$/.test(state) ? confirm(state, senderOf(event)) : null))
  ipcMain.on('steam-cancel', () => stop?.())
  ipcMain.handle('steam-name', (_event, id: unknown) => (typeof id === 'string' && /^7656119\d{10}$/.test(id) ? nameOf(id) : null))
}

/** Without an ID and a problem, nobody signed in. */
export function signIn(open: (url: string) => Promise<void> = (url) => shell.openExternal(url)): Promise<SignedIn> {
  stop?.()
  return new Promise((resolve) => {
    // Only the browser that was sent to Steam knows it.
    const state = randomBytes(24).toString('hex')
    let origin = ''
    let isAsking = false

    const server: Server = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', origin)
      const reply = (status: number, title: string, text: string) => {
        response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' })
        response.end(pageOf(title, text))
      }
      if (request.method !== 'GET' || `http://${request.headers.host}` !== origin || url.pathname !== '/' || url.searchParams.get('state') !== state || isAsking) return reply(404, 'Nothing here', 'Carbon Suite didn’t ask for this.')
      isAsking = true
      const answer = await check(url, `${origin}/?state=${state}`)
      if (answer.id) reply(200, 'Signed in', 'Go back to Carbon Suite. You can close this tab.')
      else reply(200, 'Not signed in', `${answer.problem ?? 'Steam didn’t say who you are.'} You can try again in Carbon Suite.`)
      finish(answer)
    })

    const timer = setTimeout(() => finish({ id: null }), PATIENCE)
    function finish(answer: SignedIn) {
      clearTimeout(timer)
      if (stop === cancel) stop = null
      server.close()
      resolve(answer)
    }
    const cancel = () => finish({ id: null })
    stop = cancel

    server.on('error', () => finish({ id: null, problem: 'The app couldn’t listen for Steam’s answer on this computer.' }))
    server.listen(0, '127.0.0.1', () => {
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      const asked = new URLSearchParams({
        'openid.ns': NAMESPACE,
        'openid.mode': 'checkid_setup',
        'openid.return_to': `${origin}/?state=${state}`,
        'openid.realm': origin,
        'openid.identity': ANYONE,
        'openid.claimed_id': ANYONE,
      })
      open(`${LOGIN}?${asked}`).catch(() => finish({ id: null, problem: 'Your browser didn’t open.' }))
    })
  })
}

// ---------- For a game server ----------

/** Game servers only take answers that Steam made for this page of the site. The app takes them before the page would load. */
const REALM = 'https://carbonmod.gg'
const RETURN = `${REALM}/tools/control-panel/steam`
const isSteam = ({ protocol, hostname }: URL) => protocol === 'https:' && /^([a-z]+\.)?(steamcommunity|steampowered)\.com$/.test(hostname)

let asking: BrowserWindow | null = null

/**
 * Asks Steam in a window of the app, as only the site could get the answer out of the user's own browser. It has its own session, which
 * knows nothing of the tools, stays signed in at Steam while the app runs and is gone after that. Gives what Steam added to the address,
 * or null when somebody closed the window.
 */
function confirm(state: string, parent: BrowserWindow | null): Promise<string | null> {
  asking?.destroy()
  return new Promise((resolve) => {
    const own = session.fromPartition('steam')
    own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
    own.setPermissionCheckHandler(() => false)
    const window = new BrowserWindow({ width: 960, height: 800, parent: parent ?? undefined, backgroundColor: '#171d25', title: 'Steam', webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    asking = window
    let answer: string | null = null
    const { webContents } = window

    const look = (event: { url: string; isMainFrame: boolean; preventDefault(): void }) => {
      const url = new URL(event.url)
      if (event.isMainFrame && url.origin + url.pathname === RETURN) {
        event.preventDefault()
        if (url.searchParams.get('state') === state) answer = url.search.slice(1)
        // Not while Chromium is still in the middle of it.
        setImmediate(() => window.isDestroyed() || window.close())
      } else if (event.isMainFrame && !isSteam(url)) event.preventDefault()
    }
    webContents.on('will-navigate', look)
    webContents.on('will-redirect', look)
    webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    // There is no address bar, so the title says whose page it is.
    window.on('page-title-updated', (event) => event.preventDefault())
    webContents.on('did-navigate', (_event, url) => window.setTitle(new URL(url).host))
    window.on('closed', () => {
      if (asking === window) asking = null
      resolve(answer)
    })

    const asked = new URLSearchParams({
      'openid.ns': NAMESPACE,
      'openid.mode': 'checkid_setup',
      'openid.return_to': `${RETURN}?state=${state}`,
      'openid.realm': REALM,
      'openid.identity': ANYONE,
      'openid.claimed_id': ANYONE,
    })
    window.loadURL(`${LOGIN}?${asked}`).catch(() => {})
  })
}

/** Reads what the browser brought back, and asks Steam if it is from there. */
async function check({ searchParams }: URL, returnTo: string): Promise<SignedIn> {
  const get = (name: string) => searchParams.get(`openid.${name}`) ?? ''
  if (get('mode') !== 'id_res') return { id: null }

  const signed = get('signed').split(',')
  const id = /^https?:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/.exec(get('claimed_id'))?.[1]
  // With two values for one name, Steam could look at the other one.
  const isPlain = new Set(searchParams.keys()).size === [...searchParams.keys()].length
  if (!id || !isPlain || get('op_endpoint') !== LOGIN || get('return_to') !== returnTo || MUST_BE_SIGNED.some((x) => !signed.includes(x))) return { id: null, problem: 'That wasn’t an answer from Steam.' }

  const fields = new URLSearchParams([...searchParams].filter(([name]) => name.startsWith('openid.')))
  fields.set('openid.mode', 'check_authentication')
  try {
    const response = await net.fetch(LOGIN, { method: 'POST', body: fields.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, credentials: 'omit', signal: AbortSignal.timeout(15_000), bypassCustomProtocolHandlers: true })
    if (!response.ok) throw new Error(`Steam answered ${response.status}`)
    return (await response.text()).split('\n').includes('is_valid:true') ? { id } : { id: null, problem: 'Steam didn’t confirm that.' }
  } catch {
    return { id: null, problem: 'Steam didn’t answer.' }
  }
}

/** The name on a public profile, or null when Steam doesn't say. */
export async function nameOf(id: string) {
  try {
    const response = await net.fetch(`https://steamcommunity.com/profiles/${id}?xml=1`, { credentials: 'omit', signal: AbortSignal.timeout(10_000), bypassCustomProtocolHandlers: true })
    if (!response.ok) return null
    return /<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/.exec(await response.text())?.[1]?.trim().slice(0, 64) || null
  } catch {
    return null
  }
}

const pageOf = (title: string, text: string) => `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>
body { display: grid; place-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; background: #141312; color: #ece8e2; font: 16px/1.5 system-ui, sans-serif; }
h1 { margin: 0 0 6px; font-size: 26px; }
p { margin: 0; color: #a8a29a; }
</style>
<h1>${title}</h1>
<p>${text}</p>
</html>`
