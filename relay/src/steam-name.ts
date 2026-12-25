import type { Env } from './index'

/** carbonmod.gg, the Windows app of the Map Editor, and the site while someone works on it. */
const ORIGINS = /^(https:\/\/carbonmod\.gg|app:\/\/editor|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/

/**
 * The name on a public Steam profile, for whoever signed in. Steam doesn't let other sites' pages read it, and carbonmod.gg
 * is only files, so this asks. Nothing is kept.
 */
export async function steamName(id: string, request: Request, env: Env, address: string) {
  const origin = request.headers.get('Origin') ?? ''
  if (!ORIGINS.test(origin)) return new Response('This address is for carbonmod.gg.\n', { status: 403 })
  const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
  // Counted apart, so it can't keep anyone from connecting.
  if (!(await env.NAMES.limit({ key: address })).success) return new Response(null, { status: 429, headers })

  let text: string
  try {
    const response = await fetch(`https://steamcommunity.com/profiles/${id}?xml=1`, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error(`Steam answered ${response.status}`)
    text = await response.text()
  } catch {
    return new Response(null, { status: 502, headers })
  }
  const name = /<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/.exec(text)?.[1]?.trim()
  // Steam also answers like this when it is asked too often.
  if (!name) return new Response(null, { status: 502, headers })
  return Response.json({ name: name.slice(0, 64) }, { headers: { ...headers, 'Cache-Control': 'private, max-age=3600' } })
}
