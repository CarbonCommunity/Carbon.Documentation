import MiniSearch from 'minisearch'
import type { MadePage } from './content'
import { addressOf, pageFiles, readPage } from './content'
import { renderMarkdown } from './markdown'

const HEADING = /<h(\d)[^>]*>(.*?)<a[^>]* href="#([^"]*)"[^>]*>.*?<\/a><\/h\1>/g
const withoutTags = (html: string) => html.replace(/<[^>]*>/g, '')

/** A page is found by the part of it that fits, so every heading becomes an entry of its own. */
function* sectionsOf(html: string) {
  const headings = [...html.matchAll(HEADING)]
  let parents: string[] = []
  for (const [index, match] of headings.entries()) {
    const level = Number(match[1]) - 1
    const title = withoutTags(match[2]!).trim()
    const text = html.slice(match.index + match[0].length, headings[index + 1]?.index)
    if (!title || !text) continue
    const titles = [...parents.slice(0, level).filter(Boolean)]
    yield { anchor: match[3]!, title, titles, text: withoutTags(text) }
    if (level === 0) parents = [title]
    else parents[level] = title
  }
}

/** The index the search window loads, as JSON for MiniSearch. */
export async function buildSearchIndex(madePages: Record<string, MadePage[]>) {
  const index = new MiniSearch({ fields: ['title', 'titles', 'text'], storeFields: ['title', 'titles'] })
  for (const file of pageFiles()) {
    if (madePages[file]) continue // Found by their names, from lib/lookup.data.ts
    const { html, page } = await renderMarkdown(readPage(file), file)
    if (page.frontmatter.search === false) continue
    for (const { anchor, ...section } of sectionsOf(html)) index.add({ id: `${addressOf(file)}#${anchor}`, ...section })
  }
  return JSON.stringify(index)
}
