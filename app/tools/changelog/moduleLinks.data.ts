import { readFileSync } from 'node:fs'
import { defineLoader } from '../../../build/loader'

/** Module name in lower case letters, and the page about it. */
declare const data: Record<string, string>
export { data }

const file = new URL('../../../data/modules.json', import.meta.url)

export default defineLoader({
  load(): Record<string, string> {
    const modules: { name: string; slug: string }[] = JSON.parse(readFileSync(file, 'utf8'))
    return Object.fromEntries(modules.map((x) => [x.name.toLowerCase().replace(/[^a-z]/g, ''), x.slug]))
  },
})
