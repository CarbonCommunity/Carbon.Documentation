import { net } from 'electron'
import type { SkinList } from '../../app/tools/map-editor/model/skins'
import { RUST } from './skins'

const PAGE = 'https://steamcommunity.com/workshop/browse/'
const SORTS = new Set(['accepted', 'trend', 'mostrecent'])

interface Found { publishedfileid: string; title: string; preview_url: string }

/** One page of the skins on Steam's Workshop. Steam only gives its list to those with a key, so this reads what its website has in it. */
export async function browse(asked: URLSearchParams): Promise<SkinList> {
  const text = asked.get('text')?.trim() ?? ''
  const sort = asked.get('sort') ?? ''
  const url = new URL(PAGE)
  url.search = new URLSearchParams({
    appid: RUST,
    section: 'mtxitems',
    'requiredtags[]': asked.get('type') ?? '',
    browsesort: text ? 'textsearch' : SORTS.has(sort) ? sort : 'accepted',
    ...(text && { searchtext: text }),
    p: String(Math.max(1, Number(asked.get('page')) || 1)),
    l: 'english',
  }).toString()
  const response = await net.fetch(url.href, { credentials: 'omit', signal: AbortSignal.timeout(20_000), bypassCustomProtocolHandlers: true }).catch(() => null)
  if (!response) throw new Error('Steam didn’t answer. Is there internet?')
  if (response.status === 429) throw new Error('Steam wants a pause. Try again in a few minutes.')
  const list = response.ok ? listIn(await response.text()) : null
  if (!list) throw new Error('Steam’s list of skins couldn’t be read.')
  return {
    pages: list.total_pages,
    skins: list.results.map((x) => ({ id: x.publishedfileid, name: x.title, picture: x.preview_url && `${x.preview_url}?imw=200&imh=200&ima=fit&impolicy=Letterbox` })),
  }
}

/** The website keeps the answers its page is made of in a script, as JSON in a string in JSON. */
function listIn(html: string): { total_pages: number; results: Found[] } | null {
  const START = '"queryData":"'
  const from = html.indexOf(START) + START.length
  if (from < START.length) return null
  let to = from
  while (to < html.length && html[to] !== '"') to += html[to] === '\\' ? 2 : 1
  try {
    const { queries } = JSON.parse(JSON.parse(html.slice(from - 1, to + 1)))
    const data = queries.find((x: any) => x.queryKey[0] === 'workshop_browse')?.state.data
    return Array.isArray(data?.results) ? data : null
  } catch {
    return null
  }
}
