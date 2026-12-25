import { createNonce, hashText } from './keys'

/**
 * Signing in with Steam, for every tool that needs it. A tool opens steam.md of this site in a window of its own. That page
 * says what the Steam ID is for and goes on to Steam. Steam sends the window back with an answer in the address, and the
 * page hands it to the tool that asked.
 * Neither believes it. The Control Panel passes it on to the game server, which asks Steam. SteamSignIn.cs in the Carbon
 * repository is the other end. The Map Editor only shows someone's own player with it, so there it doesn't have to be proven.
 */
const LOGIN = 'https://steamcommunity.com/openid/login'
const NAMESPACE = 'http://specs.openid.net/auth/2.0'
const ANYONE = `${NAMESPACE}/identifier_select`
const CHANNEL = 'carbon-steam'
const PAGE = '/steam'

export type Purpose = 'control-panel' | 'map-editor'

/** Where Steam sends people back to. Game servers only take answers that were made for the first one, so it can't move. */
const RETURNS: Record<Purpose, string> = { 'control-panel': '/tools/control-panel/steam', 'map-editor': PAGE }

/** What a tool asks for. The answer comes back with the same state. */
export interface SteamRequest {
  purpose: Purpose
  state: string
  /** The game server that gets to know who it is. */
  server?: string
}

type Message = { kind: 'answer'; state: string; answer: string } | { kind: 'received'; state: string }

/** What comes back only works for this server and this browser's key. */
export const requestForServer = async (serverId: string, deviceId: string, server: string): Promise<SteamRequest> => ({
  purpose: 'control-panel',
  state: await hashText(`carbon-panel-1 steam ${serverId} ${deviceId}`),
  server,
})

export const requestForMap = (): SteamRequest => ({ purpose: 'map-editor', state: createNonce() })

const isState = (text: string | null): text is string => /^[\w-]{43}$/.test(text ?? '')

/** Behind the #, as that part never gets sent to the site. */
const pageOf = ({ purpose, state, server = '' }: SteamRequest) => `${location.origin}${PAGE}#${new URLSearchParams({ for: purpose, state, server })}`

/** The request this page was opened with, if any. */
export function requestIn(hash: string): SteamRequest | null {
  const params = new URLSearchParams(hash.slice(1))
  const [purpose, state] = [params.get('for'), params.get('state')]
  if (!purpose || !Object.hasOwn(RETURNS, purpose) || !isState(state)) return null
  return { purpose: purpose as Purpose, state, server: params.get('server')?.slice(0, 100) || undefined }
}

/** What Steam's answer belongs to, on the page it came back to. */
export function requestOf(path: string, params: URLSearchParams): SteamRequest | null {
  const state = params.get('state')
  if (!isState(state)) return null
  return { purpose: path.startsWith(RETURNS['control-panel']) ? 'control-panel' : 'map-editor', state }
}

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

/** Opens the page and waits for the answer. Has to run in a click, or the browser blocks the window. Null when it did. */
export function openSteam(request: SteamRequest, onAnswer: (answer: string) => void) {
  const width = Math.min(960, screen.availWidth)
  const height = Math.min(800, screen.availHeight)
  const opened = window.open(pageOf(request), CHANNEL, `popup,width=${width},height=${height},left=${(screen.availWidth - width) / 2},top=${(screen.availHeight - height) / 2}`)
  if (!opened) return null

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
