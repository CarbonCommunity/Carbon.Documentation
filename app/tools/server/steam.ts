import { ref, watch } from 'vue'
import { desktopApp } from '../map-editor/model/desktop'
import { createNonce, forgetKeys, hashText } from './keys'
import { RELAY } from './relay-address'

/**
 * Who uses this browser, for every tool that needs to know. steam.md of this site is where people sign in and out: it
 * says what the Steam ID is for and goes on to Steam, which sends the window back there with an answer in the address.
 * The ID stays in this browser. Nothing here proves it: the Control Panel passes the answer on to the game server, which
 * asks Steam. SteamSignIn.cs in the Carbon repository is the other end.
 */
const LOGIN = 'https://steamcommunity.com/openid/login'
const NAMESPACE = 'http://specs.openid.net/auth/2.0'
const ANYONE = `${NAMESPACE}/identifier_select`
const CHANNEL = 'carbon-steam'
const PAGE = '/steam'
const ID_KEY = 'carbon-steam-id'
const NAME_KEY = 'carbon-steam-name'
/** How long a name counts before it is looked up again (ms). */
const NAME_LASTS = 24 * 60 * 60_000
const ASKED_KEY = 'carbon-steam-asked'
/** How long someone may take at Steam (ms). */
const PATIENCE = 60 * 60_000

export type Purpose = 'account' | 'control-panel' | 'map-editor'

/** Where Steam sends people back to. Game servers only take answers that were made for the one of the panel, so it can't move. */
const RETURNS: Record<Purpose, string> = { account: PAGE, 'control-panel': '/tools/control-panel/steam', 'map-editor': PAGE }

/** What Steam gets asked for. The answer comes back with the same state. */
export interface SteamRequest {
  purpose: Purpose
  state: string
  /** The game server that gets to know who it is. */
  server?: string
}

type Message = { kind: 'answer'; state: string; answer: string } | { kind: 'received'; state: string } | { kind: 'signed-out' }

// ---------- Who it is ----------

function load(key: string) {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function keep(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    // Private windows can refuse storage. It then lasts until the page closes.
  }
}

const cleanId = (text: string | null) => (/^7656119\d{10}$/.test(text ?? '') ? text! : '')

/** The Steam ID of whoever is signed in, or nothing. Every tab has the same one. Only `setSteamId` changes it. */
export const steamId = ref('')
/** The name on their profile. Empty while it isn't known, as Steam doesn't always answer. */
export const steamName = ref('')

/** Steam only lets its own pages read it, and this site is only files. So the app asks, or the relay: relay/src/steam-name.ts. */
async function lookUpName(id: string) {
  const app = desktopApp()
  if (app) return app.steamName(id)
  const response = await fetch(`${RELAY.replace(/^ws/, 'http')}/steam-name/${id}`).catch(() => null)
  return response?.ok ? ((await response.json()) as { name: string }).name : null
}

async function findName() {
  const id = steamId.value
  steamName.value = ''
  if (!id) return keep(NAME_KEY, '')
  try {
    const known = JSON.parse(load(NAME_KEY) || 'null') as { id: string; name: string; at: number } | null
    if (known?.id === id) {
      steamName.value = String(known.name)
      if (Date.now() - known.at < NAME_LASTS) return
    }
    // Steam turns down about every second question of the relay.
    for (const wait of [0, 1000, 2000, 4000, 8000]) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      if (id !== steamId.value) return
      const name = await lookUpName(id)
      if (id !== steamId.value) return
      if (!name) continue
      steamName.value = name
      return keep(NAME_KEY, JSON.stringify({ id, name, at: Date.now() }))
    }
  } catch {
    // The ID says enough.
  }
}

if (typeof window !== 'undefined') {
  steamId.value = cleanId(load(ID_KEY))
  watch(steamId, findName, { immediate: true })
  window.addEventListener('storage', (event) => {
    if (event.key === ID_KEY || event.key === null) steamId.value = cleanId(load(ID_KEY))
  })
}

export function setSteamId(id: string) {
  steamId.value = cleanId(id)
  keep(ID_KEY, steamId.value)
}

/** Forgets who it is, and the keys game servers know this browser by, so all of them ask for Steam again. */
export async function signOutOfSteam() {
  setSteamId('')
  const channel = new BroadcastChannel(CHANNEL)
  channel.postMessage({ kind: 'signed-out' } satisfies Message)
  channel.close()
  await forgetKeys()
}

/** Runs when someone signs out, in this tab or another. */
export function onSignedOut(run: () => void) {
  new BroadcastChannel(CHANNEL).onmessage = ({ data }: MessageEvent<Message>) => data.kind === 'signed-out' && run()
}

// ---------- Asking Steam ----------

type Asked = Record<string, Omit<SteamRequest, 'state'> & { at: number }>

function readAsked(): Asked {
  try {
    const all = Object.entries(JSON.parse(load(ASKED_KEY) || '{}') as Asked)
    return Object.fromEntries(all.filter(([, x]) => Object.hasOwn(RETURNS, x.purpose) && Date.now() - x.at < PATIENCE))
  } catch {
    return {}
  }
}

/**
 * Notes that this browser asked. An answer to anything else isn't believed: a link made by someone else could sign people in
 * as a stranger, and they would copy the stranger's ID into the command that says who owns their server.
 */
export function noteAsked({ state, purpose, server }: SteamRequest) {
  keep(ASKED_KEY, JSON.stringify({ ...readAsked(), [state]: { purpose, server, at: Date.now() } }))
}

export function askedFor(state: string | null): SteamRequest | null {
  const asked = readAsked()
  return state && Object.hasOwn(asked, state) ? { state, purpose: asked[state].purpose, server: asked[state].server } : null
}

export function forgetAsked(state: string) {
  const { [state]: _, ...rest } = readAsked()
  keep(ASKED_KEY, Object.keys(rest).length ? JSON.stringify(rest) : '')
}

/** What comes back only works for this server and this browser's key. */
export const requestForServer = async (serverId: string, deviceId: string, server: string): Promise<SteamRequest> => ({
  purpose: 'control-panel',
  state: await hashText(`carbon-panel-1 steam ${serverId} ${deviceId}`),
  server,
})

export const requestFor = (purpose: Exclude<Purpose, 'control-panel'>): SteamRequest => ({ purpose, state: createNonce() })

/** The request this page was opened with, if any. It is behind the #, as that part never gets sent to the site. */
export const requestIn = (hash: string) => askedFor(new URLSearchParams(hash.slice(1)).get('state'))

/** Only answers for a game server come back here. */
export const isPanelReturn = (path: string) => path.startsWith(RETURNS['control-panel'])

/** Where Steam asks who someone is. */
export const steamAddress = ({ purpose, state }: SteamRequest) =>
  `${LOGIN}?${new URLSearchParams({
    'openid.ns': NAMESPACE,
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${location.origin}${RETURNS[purpose]}?state=${state}`,
    'openid.realm': location.origin,
    'openid.identity': ANYONE,
    'openid.claimed_id': ANYONE,
  })}`

function openPage(request?: SteamRequest) {
  if (request) noteAsked(request)
  const width = Math.min(960, screen.availWidth)
  const height = Math.min(800, screen.availHeight)
  const address = `${location.origin}${PAGE}${request ? `#state=${request.state}` : ''}`
  return window.open(address, CHANNEL, `popup,width=${width},height=${height},left=${(screen.availWidth - width) / 2},top=${(screen.availHeight - height) / 2}`)
}

/** Opens the page to sign in, or to see who is and sign out. Has to run in a click. False when the browser blocked it. */
export function openAccount(purpose: 'account' | 'map-editor' = 'account') {
  const app = desktopApp()
  if (!app) return openPage(steamId.value ? undefined : requestFor(purpose)) !== null
  void app.signIn().then(({ id }) => id && setSteamId(id))
  return true
}

/** Opens the page and waits for the answer a game server needs. Has to run in a click, or the browser blocks the window. Null when it did. */
export function openSteam(request: SteamRequest, onAnswer: (answer: string) => void) {
  const app = desktopApp()
  if (app) {
    let isWanted = true
    void app.confirmSteam(request.state).then((answer) => {
      const id = answer && steamIdIn(answer)
      if (!id || !isWanted) return
      setSteamId(id)
      onAnswer(answer)
    })
    return () => void (isWanted = false)
  }
  if (!openPage(request)) return null

  const { state } = request
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.kind !== 'answer' || data.state !== state) return
    channel.postMessage({ kind: 'received', state } satisfies Message)
    channel.close()
    onAnswer(data.answer)
  }
  return () => channel.close()
}

/** The Steam ID in what Steam gave, or nothing when someone cancelled. Only asking Steam finds out if it's real. */
export const steamIdIn = (answer: string) => /\/openid\/id\/(7656119\d{10})$/.exec(new URLSearchParams(answer).get('openid.claimed_id') ?? '')?.[1] ?? ''

/** On the page Steam returns to: hands the answer to the window that asked. */
export function deliverAnswer(answer: string, onReceived: () => void) {
  const state = new URLSearchParams(answer).get('state') ?? ''
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.kind === 'received' && data.state === state) onReceived()
  }
  channel.postMessage({ kind: 'answer', state, answer } satisfies Message)
}
