import tailwindcss from '@tailwindcss/vite'
import { headScript } from './app/lib/prefs'
import site, { hostname } from './build/site'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: [site],
  telemetry: false,
  devtools: { enabled: false },
  devServer: { port: 5173 },

  alias: { '@data': fileURL('./data') },
  dir: { public: fileURL('./site/public') },
  pages: true,
  // Every import is written out, so a file says where its parts come from.
  components: false,
  imports: { autoImport: false },

  css: [
    '@fontsource-variable/archivo/wdth.css',
    '@fontsource-variable/jetbrains-mono',
    '~/styles/tokens.css',
    '~/styles/base.css',
    '~/styles/prose.css',
    '~/styles/code.css',
    '~/styles/depth.css',
    '~/styles/tailwind.css',
  ],

  app: {
    head: {
      htmlAttrs: { lang: 'en-US', dir: 'ltr' },
      charset: 'utf-8',
      viewport: 'width=device-width,initial-scale=1',
      script: [{ innerHTML: headScript, tagPriority: 'critical' }],
      link: [
        { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'alternate', type: 'application/rss+xml', title: 'Carbon news', href: '/rss.xml' },
      ],
      meta: [
        { name: 'theme-color', content: '#141312' },
        { property: 'og:site_name', content: 'Carbon' },
        { property: 'og:type', content: 'website' },
        { property: 'og:image', content: `${hostname}/social.png` },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
    },
  },

  // One stylesheet the browser keeps, not a copy of it in each of 800 pages.
  features: { inlineStyles: false },
  experimental: {
    // build/site.ts writes the data of pages to files of its own.
    payloadExtraction: false,
    appManifest: false,
  },

  vite: {
    plugins: [tailwindcss()],
    vue: { include: [/\.vue$/, /\.md$/] },
    build: { chunkSizeWarningLimit: 1500 },
  },

  nitro: {
    preset: 'cloudflare_module',
    prerender: { crawlLinks: false, autoSubfolderIndex: false, failOnError: true, concurrency: 8 },
    cloudflare: {
      deployConfig: true,
      nodeCompat: true,
      wrangler: { name: 'carbonmod-site' },
    },
  },

  typescript: {
    tsConfig: { compilerOptions: { noUncheckedIndexedAccess: false, allowImportingTsExtensions: true } },
  },
})

function fileURL(path: string) {
  return new URL(path, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
}
