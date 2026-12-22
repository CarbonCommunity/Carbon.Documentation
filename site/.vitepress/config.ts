import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'
import { writeFeed } from './feed'
import { devRedirects, writeRedirects } from './redirects'
import { headScript } from './theme/lib/prefs'

const hostname = 'https://carbonmod.gg'
const description = 'Carbon is a free modding framework for Rust servers. It runs your plugins, keeps itself up to date and comes with an in-game admin panel.'

export default defineConfig({
  lang: 'en-US',
  title: 'Carbon',
  titleTemplate: ':title · Carbon',
  description,
  cleanUrls: true,
  lastUpdated: false,
  appearance: 'force-dark',
  // Shown inside the page of their module.
  srcExclude: ['modules/guides/**'],
  // The API has 700 pages. Without this each of them lists all the others.
  metaChunk: true,
  sitemap: { hostname },
  head: [
    ['script', {}, headScript],
    ['link', { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' }],
    ['link', { rel: 'icon', href: '/favicon.ico', sizes: '32x32' }],
    ['link', { rel: 'alternate', type: 'application/rss+xml', title: 'Carbon news', href: '/rss.xml' }],
    ['meta', { name: 'theme-color', content: '#141312' }],
    ['meta', { property: 'og:site_name', content: 'Carbon' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:image', content: `${hostname}/social.png` }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],
  transformPageData(page) {
    const path = page.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
    const head = (page.frontmatter.head ??= [])
    head.push(
      ['link', { rel: 'canonical', href: `${hostname}/${path}` }],
      ['meta', { property: 'og:title', content: page.title || 'Carbon' }],
      ['meta', { property: 'og:description', content: page.description || description }]
    )
  },
  markdown: {
    theme: { light: 'vesper', dark: 'vesper' },
    image: { lazyLoading: true },
    // Server commands and output. Has no grammar, only a name.
    languages: [{ name: 'console', scopeName: 'source.console', patterns: [], repository: {} }],
  },
  themeConfig: {
    // Only for the index it builds. The search window is our own.
    search: { provider: 'local' },
  },
  vite: {
    plugins: [devRedirects()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./theme', import.meta.url)),
        '@data': fileURLToPath(new URL('../../data', import.meta.url)),
      },
    },
    server: { fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
    build: { chunkSizeWarningLimit: 1500 },
  },
  async buildEnd(site) {
    await writeRedirects(site.outDir)
    await writeFeed(site, hostname)
  },
})
