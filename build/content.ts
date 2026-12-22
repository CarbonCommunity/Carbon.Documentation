import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'
import type { Frontmatter } from '../app/lib/page-data'

// The folder of a build differs from the one of this file, so nothing here goes by import.meta.url alone.
export const root = fileURLToPath(new URL('..', import.meta.url))
export const siteDir = `${root.replaceAll('\\', '/').replace(/\/$/, '')}/site`

/** Shown inside the page of their module. */
export const isPartial = (file: string) => file.startsWith('modules/guides/')

/** Every Markdown file that is a page, as paths in site/. */
export const pageFiles = () =>
  readdirSync(siteDir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.md') && !file.startsWith('public/') && !isPartial(file))
    .sort()

/** "owners/index.md" is at "/owners/", "help.md" at "/help" */
export const addressOf = (file: string) => `/${file.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')}`

export const readPage = (file: string) => readFileSync(`${siteDir}/${file}`, 'utf8')

/** The frontmatter of every news post, newest first. */
export function newsPosts() {
  return pageFiles()
    .filter((file) => /^news\/[^/]+\//.test(file))
    .map((file) => {
      const frontmatter = matter(readPage(file)).data as Frontmatter
      return { url: addressOf(file), frontmatter, date: new Date(frontmatter.date) }
    })
    .sort((a, b) => b.date.getTime() - a.date.getTime())
}

/** One page made from data, for a file like site/api/[slug].md. The file next to it, [slug].paths.ts, lists them. */
export interface MadePage {
  slug: string
  title: string
  description: string
  source?: string
  params: unknown
}
