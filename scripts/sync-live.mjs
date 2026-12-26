// Saves what Carbon publishes (hooks, releases, release notes) into data/, so the site builds
// without the network and search can index it. The browser refreshes releases on its own.
import { readFile, writeFile } from 'node:fs/promises'

const api = 'https://api.carbonmod.gg'

// GitHub answers only 60 requests an hour without a token. Its own workflows have one.
const token = process.env.GITHUB_TOKEN

async function get(url) {
  const headers = { 'User-Agent': 'carbonmod.gg-sync', ...(token && url.startsWith('https://api.github.com/') && { Authorization: `Bearer ${token}` }) }
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000), headers })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.json()
}

const save = (name, value) => writeFile(new URL(`../data/${name}.json`, import.meta.url), JSON.stringify(value, null, '\t') + '\n')

const [hooks, releases, changelogs, assets] = await Promise.all([
  get(`${api}/meta/carbon/hooks.json`),
  get(`${api}/releases/`),
  get(`${api}/meta/carbon/changelogs.json`),
  get('https://api.github.com/repos/CarbonCommunity/Carbon/releases?per_page=30'),
])

// The published descriptions are machine-written. These replace the ones that don't match the game's code.
const corrections = JSON.parse(await readFile(new URL('hook-summaries.json', import.meta.url), 'utf8'))

const all = Object.values(hooks).flat()
if (all.length < 500) throw new Error(`Only ${all.length} hooks, that can't be right`)

await save(
  'hooks',
  all
    .map((x) => ({
      name: x.Name,
      ...(x.FullName !== x.Name && { fullName: x.FullName }),
      category: x.Category,
      summary: corrections[x.Name] ?? (x.Descriptions?.join(' ') || undefined),
      parameters: x.Parameters.map((p) => ({ name: p.name, type: p.typeName, ...(p.byRef && { byRef: true }), ...(p.optional && { optional: true }) })),
      returns: x.ReturnTypeName,
      behavior: x.ReturnBehavior,
      flags: x.Flags || undefined,
      ...(!x.OxideCompatible && { carbonOnly: true }),
      ...(x.TargetName && { target: `${x.TargetName}.${x.MethodName}` }),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
)

// Builds that are on GitHub but not in Carbon's API. Their version is in the .info file next to the archives.
const listed = new Set(releases.map((x) => x.name))
const unlisted = await Promise.all(
  assets
    .filter((r) => r.tag_name.endsWith('_build') && !listed.has(r.tag_name))
    .map(async (r) => {
      const file = r.assets.find((a) => a.name.endsWith('.info'))
      if (!file) return null
      const info = await get(file.browser_download_url)
      return { name: r.tag_name, version: info.Version, date: Date.parse(r.published_at) / 1000, protocol: info.Protocol ?? null }
    })
)
releases.push(...unlisted.filter(Boolean))

await save(
  'releases',
  releases.map((x) => {
    const files = assets.find((r) => r.tag_name === x.name)?.assets.map((a) => a.name).filter((n) => !n.endsWith('.info')) ?? []
    return { tag: x.name, version: x.version, date: x.date, protocol: x.protocol, files }
  })
)

await save('changelogs', changelogs)

console.log(`${all.length} hooks, ${releases.length} releases, ${changelogs.length} release notes`)
