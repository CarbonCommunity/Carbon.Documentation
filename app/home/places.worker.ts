import { readServer, type ListedServer } from '../tools/server-browser/servers'

/** Servers running Carbon that are close to each other, in one country. */
export interface Place {
  lon: number
  lat: number
  country: string
  continent: string
  servers: number
  players: number
}

/** In degrees. Closer ones would cover each other on the globe. */
const NEAR = 2.5

async function load(): Promise<Place[]> {
  const response = await fetch('https://api.carbonmod.gg/serverlist/')
  if (!response.ok) throw new Error(`The server list answered ${response.status}`)
  const list: { Servers: (ListedServer & { lo: number; la: number })[] } = await response.json()

  const places: Place[] = []
  // A few are listed twice under one address.
  for (const listed of new Map(list.Servers.map((x) => [`${x.ip}:${x.port}`, x])).values()) {
    const server = readServer(listed)
    if (server.framework !== 'carbon') continue
    const { lo: lon, la: lat } = listed
    let place = places.find((x) => x.country === server.country && Math.abs(x.lat - lat) < NEAR && Math.abs(x.lon - lon) < NEAR)
    if (!place) places.push((place = { lon, lat, country: server.country, continent: server.continent, servers: 0, players: 0 }))
    place.servers++
    place.players += server.players
  }
  return places
}

load().then(
  (places) => postMessage(places),
  () => postMessage(null)
)
