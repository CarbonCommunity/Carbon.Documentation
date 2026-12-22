import { newsPosts } from '../../build/content'
import { defineLoader } from '../../build/loader'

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

export default defineLoader({
  load: (): NewsItem[] =>
    newsPosts().map(({ url, frontmatter, date }) => ({
      url,
      title: frontmatter.title!,
      description: frontmatter.description!,
      date: date.toISOString().slice(0, 10),
      author: frontmatter.author,
      tags: frontmatter.tags ?? [],
      cover: frontmatter.cover,
      scene: frontmatter.scene,
    })),
})
