import { createContentLoader } from 'vitepress'

export interface NewsItem {
  title: string
  description: string
  url: string
  /** Year-month-day */
  date: string
  author: string
  tags: string[]
  /** The artwork, with a transparent background */
  cover: string
  /** The screenshot behind it, a name from /news/scenes */
  scene: string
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
        author: frontmatter.author,
        tags: frontmatter.tags ?? [],
        cover: frontmatter.cover,
        scene: frontmatter.scene,
      }))
      .sort((a, b) => b.date.localeCompare(a.date)),
})
