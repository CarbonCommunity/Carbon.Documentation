import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createError, defineEventHandler } from 'h3'

/**
 * The content of a page made from data, at /_data/api/Something.json. The build writes them all to files,
 * so once the site is online nothing gets here but addresses that don't exist.
 */
export default defineEventHandler(async (event) => {
  const path = decodeURIComponent(event.path.split('?')[0]!).slice('/_data/'.length)
  if ((import.meta.prerender || import.meta.dev) && /^[\w-]+\/[\w.-]+\.json$/.test(path)) {
    try {
      return JSON.parse(await readFile(join(process.cwd(), 'node_modules/.cache/carbon-pages', path), 'utf8'))
    } catch {
      // Not a page. Answered below.
    }
  }
  throw createError({ statusCode: 404 })
})
