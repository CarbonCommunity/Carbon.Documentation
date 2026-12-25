import { createError, defineEventHandler, getRouterParam, setResponseHeader } from 'h3'

/** The name on a public Steam profile, for whoever signed in. Steam doesn't let other sites' pages read it, so this asks. Nothing is kept. */
export default defineEventHandler(async (event) => {
  // The Windows app of the Map Editor.
  setResponseHeader(event, 'Access-Control-Allow-Origin', 'app://editor')
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^7656119\d{10}$/.test(id)) throw createError({ statusCode: 404 })
  let text: string
  try {
    const response = await fetch(`https://steamcommunity.com/profiles/${id}?xml=1`, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error(`Steam answered ${response.status}`)
    text = await response.text()
  } catch {
    throw createError({ statusCode: 502 })
  }
  const name = /<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/.exec(text)?.[1]?.trim()
  // Steam also answers like this when it is asked too often.
  if (!name) throw createError({ statusCode: 502 })
  setResponseHeader(event, 'Cache-Control', 'private, max-age=3600')
  return { name: name.slice(0, 64) }
})
