import { readServer, type ListedServer, type Server } from './servers'

export type ListMessage = { kind: 'servers'; servers: Server[] } | { kind: 'done'; updated: number } | { kind: 'failed'; problem: string }

const send = (message: ListMessage) => postMessage(message)

/** Small enough that taking one in doesn't hold up the page. */
const CHUNK = 1000

async function load() {
  const response = await fetch('https://api.carbonmod.gg/serverlist/')
  if (!response.ok) throw new Error(`The server list answered with an error (${response.status}).`)
  const list: { Servers: ListedServer[]; PackedTimestamp: number } = await response.json()
  if (!Array.isArray(list?.Servers)) throw new Error('The server list came back in a form this page doesn’t know.')

  // A few are listed twice under one address.
  const seen = new Map(list.Servers.map((server) => [`${server.ip}:${server.port}`, server]))
  const servers = [...seen.values()].map(readServer)
  for (let i = 0; i < servers.length; i += CHUNK) send({ kind: 'servers', servers: servers.slice(i, i + CHUNK) })
  send({ kind: 'done', updated: list.PackedTimestamp })
}

load().catch((error: unknown) =>
  send({ kind: 'failed', problem: error instanceof TypeError || !(error instanceof Error) ? 'The server list couldn’t be reached. Check your connection and try again.' : error.message })
)
