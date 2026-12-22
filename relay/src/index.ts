export { Room } from './room'

export interface Env {
  ROOMS: DurableObjectNamespace<import('./room').Room>
  CONNECTS: RateLimit
}

const PATH = /^\/(server|panel)\/([a-z2-7]{32})$/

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
    const { success } = await env.CONNECTS.limit({ key: groupOf(request.headers.get('CF-Connecting-IP') ?? 'unknown') })
    if (!success) return new Response('Too many connections from your address. Wait a minute.\n', { status: 429 })

    const match = PATH.exec(new URL(request.url).pathname)
    if (!match) return new Response('Carbon’s relay. It connects the Control Panel to Rust servers: https://carbonmod.gg/tools/control-panel/\n')
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('This address is for WebSockets.\n', { status: 426 })

    return env.ROOMS.get(env.ROOMS.idFromName(match[2]!)).fetch(request)
  },
} satisfies ExportedHandler<Env>

