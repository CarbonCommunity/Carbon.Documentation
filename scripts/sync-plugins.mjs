// Saves a selection of plugins from Codefling and OxideMod into data/plugins.json, for the carousel on
// "Add your first plugin". Codefling doesn't let browsers of other sites read its list, so it's read here.
import { readFile, writeFile } from 'node:fs/promises'

const PER_GROUP = 24
const PER_AUTHOR = 2
const YEAR = 365 * 24 * 60 * 60 * 1000

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(90_000), headers: { 'User-Agent': 'carbonmod.gg-sync' } })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.json()
}

const plain = (text) => (text ?? '').replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '').replace(/\s+/g, ' ').trim()
const shorten = (text, length) => (text.length <= length ? text : `${text.slice(0, length).replace(/\s+\S*$/, '').replace(/[\s.,:;·-]+$/, '')}…`)
const key = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

// Carbon has these built in, and Codefling lists Carbon as well.
const modules = JSON.parse(await readFile(new URL('../data/modules.json', import.meta.url), 'utf8'))
const builtIn = new Set(['carbon', ...modules.flatMap((module) => [key(module.name), key(module.name.replace(/Module$/, ''))])])

// These do nothing on their own, other plugins use them.
const isApi = (x) => /\bAPI\b/.test(`${x.name} ${x.summary}`)

/** The most downloaded ones that got an update within a year, with a few from each author at most. */
function select(plugins) {
  const authors = new Map()
  return plugins
    .filter((x) => x.name && x.image && Date.now() - x.updated < YEAR && !builtIn.has(key(x.name)) && !isApi(x))
    .sort((a, b) => b.downloads - a.downloads)
    .filter((x) => {
      const count = (authors.get(x.author) ?? 0) + 1
      authors.set(x.author, count)
      return count <= PER_AUTHOR
    })
    .slice(0, PER_GROUP)
    .map(({ updated, downloads, ...plugin }) => plugin)
}

async function codefling() {
  const all = (await get('https://codefling.com/db/?category=2'))
    .filter((x) => x.compatibility && (!x.isPaid || x.isPurchasable) && x.rating >= 4)
    .filter((x) => x.url?.startsWith('https://codefling.com/') && x.primaryScreenshot?.startsWith('https://codefling.com/'))
    .map((x) => ({
      name: plain(x.title.replace(/\[.*?\]/g, '')),
      author: plain(x.author),
      summary: shorten(plain(x.description), 120),
      url: x.url,
      image: `https://codefling.com/cdn-cgi/image/width=560,height=315,quality=75,fit=cover,format=webp/${x.primaryScreenshot}`,
      paid: x.isPaid,
      updated: x.updated * 1000,
      downloads: x.downloads,
    }))
  return [...select(all.filter((x) => x.paid)), ...select(all.filter((x) => !x.paid))]
}

// uMod became OxideMod. OxideMod's own API needs a key, but the old search still answers without one.
async function oxidemod() {
  const all = []
  for (let page = 1; page <= 8; page++) {
    const { data } = await get(`https://umod.org/plugins/search.json?query=&page=${page}&sort=downloads&sortdir=desc&categories=rust`)
    all.push(...data)
  }
  const plugins = select(
    all
      .filter((x) => !x.tags_all?.split(',').includes('api'))
      .filter((x) => x.url?.startsWith('https://umod.org/plugins/') && x.icon_url?.startsWith('https://'))
      .map((x) => ({
        name: plain(x.title),
        author: plain(x.author),
        summary: shorten(plain(x.description), 120),
        url: x.url,
        image: x.icon_url,
        paid: false,
        updated: Date.parse(x.latest_release_at_atom),
        downloads: x.downloads,
      }))
  )
  for (const plugin of plugins) plugin.url = await newAddress(plugin.url)
  return plugins.filter((x) => x.url)
}

/** The old address of a plugin leads to its page on OxideMod. */
async function newAddress(url) {
  const response = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'carbonmod.gg-sync' } })
  const address = response.headers.get('location')
  return address?.startsWith('https://oxidemod.com/resources/') ? address : undefined
}

const plugins = { codefling: await codefling(), oxidemod: await oxidemod() }
for (const [source, list] of Object.entries(plugins)) {
  if (list.length < 10) throw new Error(`Only ${list.length} plugins from ${source}, that can't be right`)
}

await writeFile(new URL('../data/plugins.json', import.meta.url), JSON.stringify(plugins, null, '\t') + '\n')
console.log(`${plugins.codefling.length} plugins from Codefling, ${plugins.oxidemod.length} from OxideMod`)
