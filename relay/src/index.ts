import { steamName } from './steam-name'

export { Meeting } from './meeting'
export { Room } from './room'

export interface Env {
  ROOMS: DurableObjectNamespace<import('./room').Room>
  CONNECTS: RateLimit
  MEETINGS: DurableObjectNamespace<import('./meeting').Meeting>
  MEETS: RateLimit
  NAMES: RateLimit
}

const PATH = /^\/(server|panel|host|guest)\/([a-z2-7]{32})$/
const NAME_PATH = /^\/steam-name\/(7656119\d{10})$/

/** A home gets a whole /64 of IPv6 addresses, so those count as one. */
export function groupOf(address: string) {
  if (!address.includes(':')) return address
  const [start = '', end] = address.split('::') as [string, string?]
  const left = start ? start.split(':') : []
  const right = end ? end.split(':') : []
  const middle = end === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0')
  return [...left, ...middle, ...right].slice(0, 4).map((x) => x.padStart(4, '0').toLowerCase()).join(':')
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    const address = groupOf(request.headers.get('CF-Connecting-IP') ?? 'unknown')
    const steamId = NAME_PATH.exec(pathname)?.[1]
    if (steamId) return steamName(steamId, request, env, address)

    const match = PATH.exec(pathname)
    const isMeeting = match?.[1] === 'host' || match?.[1] === 'guest'
    // Counted apart, so shared maps can't keep a server or a panel at the same address from connecting.
    const { success } = await (isMeeting ? env.MEETS : env.CONNECTS).limit({ key: address })
    if (!success) return new Response('Too many connections from your address. Wait a minute.\n', { status: 429 })

    if (!match) return new Response('Carbon’s relay. It connects the Control Panel to Rust servers: https://carbonmod.gg/tools/control-panel/ and people who edit a map together: https://carbonmod.gg/tools/map-editor/\n')
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('This address is for WebSockets.\n', { status: 426 })

    if (isMeeting) return env.MEETINGS.get(env.MEETINGS.idFromName(match[2]!)).fetch(request)
    return env.ROOMS.get(env.ROOMS.idFromName(match[2]!)).fetch(request)
  },
} satisfies ExportedHandler<Env>

