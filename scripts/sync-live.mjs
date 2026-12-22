// Saves what Carbon publishes (hooks, releases, release notes) into data/, so the site builds
// without the network and search can index it. The browser refreshes releases on its own.
import { writeFile } from 'node:fs/promises'

const api = 'https://api.carbonmod.gg'

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'carbonmod.gg-sync' } })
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

const all = Object.values(hooks).flat()
if (all.length < 500) throw new Error(`Only ${all.length} hooks, that can't be right`)

await save(
  'hooks',
  all
    .map((x) => ({
      name: x.Name,
      ...(x.FullName !== x.Name && { fullName: x.FullName }),
      category: x.Category,
      summary: x.Descriptions?.join(' ') || undefined,
      parameters: x.Parameters.map((p) => ({ name: p.name, type: p.typeName, ...(p.byRef && { byRef: true }), ...(p.optional && { optional: true }) })),
      returns: x.ReturnTypeName,
      behavior: x.ReturnBehavior,
      flags: x.Flags || undefined,
      ...(!x.OxideCompatible && { carbonOnly: true }),
      ...(x.TargetName && { target: `${x.TargetName}.${x.MethodName}` }),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
)

await save(
  'releases',
  releases.map((x) => {
    const files = assets.find((r) => r.tag_name === x.name)?.assets.map((a) => a.name).filter((n) => !n.endsWith('.info')) ?? []
    return { tag: x.name, version: x.version, date: x.date, protocol: x.protocol, files }
  })
)

await save('changelogs', changelogs)

console.log(`${all.length} hooks, ${releases.length} releases, ${changelogs.length} release notes`)
