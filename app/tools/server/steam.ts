import { hashText } from './keys'

/**
 * Signing in with Steam. Steam sends its own window back to steam.md on this site with an answer in the address,
 * and that page hands it to the panel in the other window. Neither believes it: the panel passes it on
 * to the game server, which asks Steam. SteamSignIn.cs in the Carbon repository is the other end.
 */
const LOGIN = 'https://steamcommunity.com/openid/login'
const NAMESPACE = 'http://specs.openid.net/auth/2.0'
const ANYONE = `${NAMESPACE}/identifier_select`
const CHANNEL = 'carbon-steam'

type Message = { kind: 'answer'; state: string; answer: string } | { kind: 'received'; state: string }

/** Where to sign in. What comes back only works for this server and this browser's key. */
export async function steamAddress(serverId: string, deviceId: string) {
  const state = await hashText(`carbon-panel-1 steam ${serverId} ${deviceId}`)
  return `${LOGIN}?${new URLSearchParams({
    'openid.ns': NAMESPACE,
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${location.origin}/tools/control-panel/steam?state=${state}`,
    'openid.realm': location.origin,
    'openid.identity': ANYONE,
    'openid.claimed_id': ANYONE,
  })}`
}

const stateOf = (address: string) => new URL(new URL(address).searchParams.get('openid.return_to')!).searchParams.get('state')!

/** Opens Steam and waits for its answer. Has to run in a click, or the browser blocks the window. Null when it did. */
export function openSteam(address: string, onAnswer: (answer: string) => void) {
  const width = Math.min(960, screen.availWidth)
  const height = Math.min(800, screen.availHeight)
  const opened = window.open(address, CHANNEL, `popup,width=${width},height=${height},left=${(screen.availWidth - width) / 2},top=${(screen.availHeight - height) / 2}`)
  if (!opened) return null

  const state = stateOf(address)
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.kind !== 'answer' || data.state !== state) return
    channel.postMessage({ kind: 'received', state } satisfies Message)
    channel.close()
    onAnswer(data.answer)
  }
  return () => channel.close()
}

/** The Steam ID in what Steam gave. Only the server finds out if it's real. */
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
