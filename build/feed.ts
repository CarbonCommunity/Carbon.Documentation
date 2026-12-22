import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createContentLoader, type SiteConfig } from 'vitepress'

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Writes the news as an RSS feed to /rss.xml. Call from buildEnd. */
export async function writeFeed(site: SiteConfig, hostname: string) {
  const posts = await createContentLoader('news/*/*.md').load()
  const items = posts
    .map(({ url, frontmatter }) => ({ url: hostname + url, date: new Date(frontmatter.date), title: String(frontmatter.title), description: String(frontmatter.description) }))
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map(
      (post) => `    <item>
      <title>${escape(post.title)}</title>
      <link>${post.url}</link>
      <guid>${post.url}</guid>
      <pubDate>${post.date.toUTCString()}</pubDate>
      <description>${escape(post.description)}</description>
    </item>`
    )

  await writeFile(
    join(site.outDir, 'rss.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Carbon News</title>
    <link>${hostname}/news/</link>
    <atom:link href="${hostname}/rss.xml" rel="self" type="application/rss+xml" />
    <description>What is new in Carbon, the modding framework for Rust.</description>
    <language>en</language>
${items.join('\n')}
  </channel>
</rss>
`
  )
}
