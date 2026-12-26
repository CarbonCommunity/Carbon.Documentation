/** Writes release/latest-portable.json, in which apps look for a newer version and what is new in it. Run it after electron-builder: node portable.mjs 1.2.3 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const [version, folder = 'release'] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Which version? Like 1.2.3')

/** How many versions to tell about. Whoever is further behind sees the newest of them. */
const MOST = 12
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean)

/** The commits about the tools in the app, written for the people who use it. */
const changesOf = (range) => git('log', '--no-merges', '--format=%s', range).flatMap((x) => {
  const [, text] = x.match(/^(?:Carbon (?:Suite|Tools)|Map Editor(?: app)?|Control Panel|Layout Designer|Asset Explorer|Profiler|Server Browser|Changelog Generator|Rust files): (.+)$/) ?? []
  return text ? [text[0].toUpperCase() + text.slice(1)] : []
})

const tags = git('tag', '--list', 'map-editor-v*', '--sort=-v:refname').filter((x) => x !== `map-editor-v${version}`).slice(0, MOST)
const steps = [{ version, at: 'HEAD' }, ...tags.map((x) => ({ version: x.slice('map-editor-v'.length), at: x }))]
const news = steps.slice(0, -1).map((x, i) => ({ version: x.version, changes: changesOf(`${steps[i + 1].at}..${x.at}`) }))

const zip = readFileSync(`${folder}/Carbon-Map-Editor.zip`)
writeFileSync(`${folder}/latest-portable.json`, JSON.stringify({ version, sha512: createHash('sha512').update(zip).digest('base64'), size: zip.length, news }))
