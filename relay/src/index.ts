export { Room } from './room'

export interface Env {
  ROOMS: DurableObjectNamespace<import('./room').Room>
  CONNECTS: RateLimit
}

const PATH = /^\/(server|panel)\/([a-z2-7]{32})$/

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const match = PATH.exec(new URL(request.url).pathname)
    if (!match) return new Response('Carbon’s relay. It connects the Control Panel to Rust servers: https://carbonmod.gg/tools/control-panel/\n')
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('This address is for WebSockets.\n', { status: 426 })

    const { success } = await env.CONNECTS.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' })
    if (!success) return new Response('Too many connections from your address. Wait a minute.\n', { status: 429 })

    return env.ROOMS.get(env.ROOMS.idFromName(match[2]!)).fetch(request)
  },
} satisfies ExportedHandler<Env>

