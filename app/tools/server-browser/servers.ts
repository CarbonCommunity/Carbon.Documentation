/** What the server list says about one server, as it comes from the API. */
export interface ListedServer {
  hostname: string
  map: string | null
  players: number
  maxplayers: number
  tags: string | null
  ip: string
  port: number
  loc: string
  con: string
}

export type Framework = 'carbon' | 'oxide' | null

export interface Server {
  /** ip:port */
  address: string
  name: string
  map: string
  players: number
  maxPlayers: number
  /** Players waiting to get in */
  queued: number
  /** Two letters */
  country: string
  continent: string
  framework: Framework
  /** Codes from TAGS */
  tags: string[]
  /** 0 when the server doesn't say */
  rust: number
  /** When the current map started, in seconds. 0 when unknown. */
  started: number
  teamSize: number
  /** Tags that aren't in any list of ours */
  otherTags: string[]
  /** The tags exactly as the server sends them */
  rawTags: string
  /** Lower case text the search looks in */
  text: string
}

export const CONTINENTS: Record<string, string> = {
  EU: 'Europe',
  NA: 'North America',
  SA: 'South America',
  AS: 'Asia',
  OC: 'Oceania',
  AF: 'Africa',
}

/** Rust shortens its tags to ^ and one letter. */
export const TAGS: Record<string, { name: string; group: 'wipe' | 'type' }> = {
  w: { name: 'Weekly', group: 'wipe' },
  b: { name: 'Every two weeks', group: 'wipe' },
  m: { name: 'Monthly', group: 'wipe' },
  v: { name: 'Vanilla', group: 'type' },
  s: { name: 'Softcore', group: 'type' },
  h: { name: 'Hardcore', group: 'type' },
  p: { name: 'PvE', group: 'type' },
  r: { name: 'Roleplay', group: 'type' },
  c: { name: 'Creative', group: 'type' },
  e: { name: 'Minigame', group: 'type' },
  d: { name: 'Combat training', group: 'type' },
  i: { name: 'Battlefield', group: 'type' },
  j: { name: 'Battle royale', group: 'type' },
  k: { name: 'Build server', group: 'type' },
  t: { name: 'Tutorial', group: 'type' },
  q: { name: 'Premium', group: 'type' },
  z: { name: 'Modded', group: 'type' },
}

/** The region tags admins pick. `con` comes from the address and every server has it, so these are only for show. */
const REGION_TAGS = new Set(['NA', 'SA', 'EU', 'WA', 'EA', 'OC', 'AF'])

/** Numbers Steam and the game add for themselves: slots, players, ports, build, data center, game mode. */
const TECHNICAL = /^(mp\d|cp\d|pt|\$r|gm|cs|st|jp|h[\da-f]*$)/

export function readServer(server: ListedServer): Server {
  const raw = server.tags ?? ''
  const tags: string[] = []
  const otherTags: string[] = []
  let framework: Framework = null
  let rust = 0
  let started = 0
  let teamSize = 0
  let queued = 0

  for (const part of raw.split(',')) {
    const tag = part.trim()
    if (tag.startsWith('^')) {
      // Several can be in one: ^o^z
      for (const code of tag.split('^').filter(Boolean)) {
        if (code === 'y') framework = 'carbon'
        else if (code === 'o') framework ??= 'oxide'
        else if (!(code in TAGS)) otherTags.push(`^${code}`)
        else if (!tags.includes(code)) tags.push(code)
      }
      continue
    }
    const number = /^(v|born|ts|qp)(\d+)$/.exec(tag)
    if (number?.[1] === 'v') rust = Number(number[2])
    else if (number?.[1] === 'born') started = Number(number[2])
    else if (number?.[1] === 'ts') teamSize = Number(number[2])
    else if (number?.[1] === 'qp') queued = Number(number[2])
    else if (tag && !REGION_TAGS.has(tag) && !TECHNICAL.test(tag) && !tag.startsWith('born')) otherTags.push(tag)
  }

  const address = `${server.ip}:${server.port}`
  const map = server.map ?? ''
  return {
    address,
    name: server.hostname,
    map,
    players: server.players,
    maxPlayers: server.maxplayers,
    queued,
    country: server.loc,
    continent: server.con,
    framework,
    tags,
    rust,
    started,
    teamSize,
    otherTags,
    rawTags: raw,
    text: `${server.hostname}\n${map}\n${address}\n${otherTags.join(' ')}`.toLowerCase(),
  }
}

/* ---------- Filters ---------- */

export const SORTS = {
  players: 'Most players',
  wiped: 'Newest map',
  free: 'Most free slots',
  name: 'Name',
} as const

/** What they are called the other way around. */
export const TURNED: Record<keyof typeof SORTS, string> = {
  players: 'Fewest players',
  wiped: 'Oldest map',
  free: 'Fewest free slots',
  name: 'Name, backwards',
}

export interface Filters {
  search: string
  isAll: boolean
  region: string
  map: string
  wipe: string
  type: string
  rust: string
  min: string
  max: string
  isHidingEmpty: boolean
  sort: keyof typeof SORTS
  /** The other way around than the name of the order says. */
  isTurned: boolean
}

export const NO_FILTERS: Readonly<Filters> = {
  search: '',
  isAll: false,
  region: '',
  map: '',
  wipe: '',
  type: '',
  rust: '',
  min: '',
  max: '',
  isHidingEmpty: false,
  sort: 'players',
  isTurned: false,
}

const PARAMS: Record<keyof Filters, string> = {
  search: 'q',
  isAll: 'all',
  region: 'region',
  map: 'map',
  wipe: 'wipe',
  type: 'type',
  rust: 'rust',
  min: 'min',
  max: 'max',
  isHidingEmpty: 'hideempty',
  sort: 'sort',
  isTurned: 'turned',
}

export function filtersFrom(query: string): Filters {
  const params = new URLSearchParams(query)
  const get = (key: keyof Filters) => params.get(PARAMS[key]) ?? ''
  const digits = (key: keyof Filters) => (/^\d+$/.test(get(key)) ? get(key) : '')
  const region = get('region').toUpperCase()
  const [wipe, type, sort] = [get('wipe'), get('type'), get('sort')]
  return {
    search: get('search'),
    isAll: params.has(PARAMS.isAll),
    region: region in CONTINENTS ? region : '',
    map: get('map'),
    wipe: Object.hasOwn(TAGS, wipe) ? wipe : '',
    type: Object.hasOwn(TAGS, type) ? type : '',
    rust: digits('rust'),
    min: digits('min'),
    max: digits('max'),
    isHidingEmpty: params.has(PARAMS.isHidingEmpty),
    sort: Object.hasOwn(SORTS, sort) ? (sort as Filters['sort']) : 'players',
    isTurned: params.has(PARAMS.isTurned),
  }
}

/** Only what differs from the start. */
export function queryOf(filters: Filters) {
  const params = new URLSearchParams()
  for (const key of Object.keys(PARAMS) as (keyof Filters)[]) {
    const value = filters[key]
    if (value !== NO_FILTERS[key]) params.set(PARAMS[key], value === true ? '1' : String(value))
  }
  return params.toString()
}

const compare: Record<Filters['sort'], (a: Server, b: Server) => number> = {
  players: (a, b) => b.players - a.players,
  wiped: (a, b) => b.started - a.started,
  free: (a, b) => b.maxPlayers - b.players - (a.maxPlayers - a.players),
  name: (a, b) => a.name.localeCompare(b.name, 'en'),
}

/** Those that don't say when their map started come last, whatever the direction. */
const isUnknown = (x: Server, sort: Filters['sort']) => Number(sort === 'wiped' && !x.started)

export function findServers(servers: Server[], filters: Filters): Server[] {
  const words = filters.search.toLowerCase().split(/\s+/).filter(Boolean)
  const map = filters.map.trim().toLowerCase()
  const min = Math.max(Number(filters.min) || 0, filters.isHidingEmpty ? 1 : 0)
  // An empty field is no limit, not zero.
  const max = filters.max === '' ? Infinity : Number(filters.max)
  const rust = Number(filters.rust)
  const direction = filters.isTurned ? -1 : 1

  return servers
    .filter(
      (x) =>
        (filters.isAll || x.framework === 'carbon') &&
        x.players >= min &&
        x.players <= max &&
        (!filters.region || x.continent === filters.region) &&
        (!rust || x.rust === rust) &&
        (!filters.wipe || x.tags.includes(filters.wipe)) &&
        (!filters.type || x.tags.includes(filters.type)) &&
        (!map || x.map.toLowerCase().includes(map)) &&
        words.every((word) => x.text.includes(word))
    )
    .sort((a, b) => isUnknown(a, filters.sort) - isUnknown(b, filters.sort) || direction * compare[filters.sort](a, b) || b.players - a.players)
}
