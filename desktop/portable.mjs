/** Writes release/latest.json, in which apps look for a newer version and what is new in it, and release/notes.md for GitHub. Run it after electron-builder: node portable.mjs 1.2.3 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const [version, folder = 'release'] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Which version? Like 1.2.3')

/** How many versions to tell about. Whoever is further behind sees the newest of them. */
const MOST = 40
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean)

/** The commits about the tools in the app, written for the people who use it. */
const changesOf = (range) => git('log', '--no-merges', '--format=%s', range).flatMap((x) => {
  const [, text] = x.match(/^(?:Carbon (?:Suite|Tools)|Map Editor(?: app)?|Control Panel|Layout Designer|Asset Explorer|Profiler|Server Browser|Changelog Generator|Rust files): (.+)$/) ?? []
  return text ? [text[0].toUpperCase() + text.slice(1)] : []
})

const tags = git('tag', '--list', 'suite-v*', '--sort=-v:refname').filter((x) => x !== `suite-v${version}`).slice(0, MOST)
const steps = [{ version, at: 'HEAD' }, ...tags.map((x) => ({ version: x.slice('suite-v'.length), at: x }))]
const news = steps.slice(0, -1).map((x, i) => ({ version: x.version, changes: changesOf(`${steps[i + 1].at}..${x.at}`) }))

const zip = readFileSync(`${folder}/Carbon-Suite.zip`)
writeFileSync(`${folder}/latest.json`, JSON.stringify({ version, sha512: createHash('sha512').update(zip).digest('base64'), size: zip.length, news }))

const changes = news[0]?.changes ?? []
writeFileSync(`${folder}/notes.md`, `${changes.map((x) => `- ${x}`).join('\n') || (news.length ? 'Small changes.' : 'All tools of carbonmod.gg in one app for Windows.')}\n\nDownload \`Carbon-Suite.zip\`, unzip it into a folder of its own and open **Carbon Suite**. If Windows doesn’t know the app, pick **More info**, then **Run anyway**.\n`)
