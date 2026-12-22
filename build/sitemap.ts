import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Lists every page for search engines in /sitemap.xml. */
export async function writeSitemap(outDir: string, hostname: string, addresses: string[]) {
  const urls = addresses.map((address) => `<url><loc>${hostname}${address}</loc></url>`).join('')
  await writeFile(join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`)
}
