/** Writes release/latest-portable.json, in which zipped apps look for a newer version. Run it after electron-builder: node portable.mjs 1.2.3 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const [version, folder = 'release'] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Which version? Like 1.2.3')
const zip = readFileSync(`${folder}/Carbon-Map-Editor.zip`)
writeFileSync(`${folder}/latest-portable.json`, JSON.stringify({ version, sha512: createHash('sha512').update(zip).digest('base64') }))
