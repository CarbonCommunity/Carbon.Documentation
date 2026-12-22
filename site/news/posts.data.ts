import { createContentLoader } from 'vitepress'

export interface NewsItem {
  title: string
  description: string
  url: string
  /** Year-month-day */
  date: string
  cover: string
}

declare const data: NewsItem[]
export { data }

export default createContentLoader('news/*/*.md', {
  transform: (pages): NewsItem[] =>
    pages
      .map(({ url, frontmatter }) => ({
        url,
        title: frontmatter.title,
        description: frontmatter.description,
        date: new Date(frontmatter.date).toISOString().slice(0, 10),
        cover: frontmatter.cover,
      }))
      .sort((a, b) => b.date.localeCompare(a.date)),
})
