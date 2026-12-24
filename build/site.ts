import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { addDevServerHandler, addServerHandler, addVitePlugin, defineNuxtModule } from '@nuxt/kit'
import { eventHandler, getRequestHeader, setResponseHeader } from 'h3'
import type { DevEnvironment, Plugin } from 'vite'
import { addressOf, isPartial, pageFiles, readPage, root, siteDir, type MadePage } from './content'
import { dataLoaders, runFile } from './data'
import { writeFeed } from './feed'
import { markdownToVue, renderMarkdown } from './markdown'
import { redirectFor, redirectPage, writeRedirects } from './redirects'
import { buildSearchIndex } from './search'
import { writeSitemap } from './sitemap'

export const hostname = 'https://carbonmod.gg'

const SEARCH_INDEX = '#search-index'
const NO_PAGE_META = '\0carbon:no-page-meta'

/** Turns the Markdown files in site/ into pages, and writes what else belongs to the site. */
export default defineNuxtModule({
  meta: { name: 'carbon-site' },
  async setup(_options, nuxt) {
    const isDev = nuxt.options.dev
    const files = pageFiles()
    // The scripts in sync/ and scripts/ write these. Everything made from them has to be read again.
    if (isDev) nuxt.options.watch.push(...readdirSync(join(root, 'data')).map((name) => join(root, 'data', name)))

    // ---------- Pages made from data ----------
    // Each one is a JSON file. The page itself is the same for all of them, so the browser only gets it once.
    const made: Record<string, MadePage[]> = {}
    const madeDir = join(root, 'node_modules/.cache/carbon-pages')
    const madeFiles = new Set<string>()
    for (const file of files.filter((x) => x.includes('[slug]'))) {
      const { module, files: sources } = await runFile<{ default: { paths: () => MadePage[] } }>(`${siteDir}/${file.replace(/\.md$/, '.paths.ts')}`)
      made[file] = module.default.paths()
      if (isDev) nuxt.options.watch.push(...sources)
      for (const page of made[file]) {
        const path = join(madeDir, `${addressOf(file).replace('[slug]', page.slug)}.json`)
        const content = JSON.stringify(page)
        madeFiles.add(path)
        if (existsSync(path) && readFileSync(path, 'utf8') === content) continue
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, content)
      }
    }
    // The folder itself stays: "npm run check" gets here too, while the dev server reads from it or fills it.
    mkdirSync(madeDir, { recursive: true })
    for (const entry of readdirSync(madeDir, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name)
      if (entry.isFile() && !madeFiles.has(path)) rmSync(path, { force: true })
    }
    addServerHandler({ route: '/_data/**', handler: join(root, 'server/page-data.ts') })

    const madeAddresses = Object.entries(made).flatMap(([file, pages]) => pages.map((page) => addressOf(file).replace('[slug]', page.slug)))
    const addresses = [...files.filter((file) => !made[file]).map(addressOf), ...madeAddresses].sort()

    // ---------- Routes ----------
    nuxt.hook('pages:extend', (pages) => {
      for (const file of files) {
        const path = addressOf(file).replace('[slug]', ':slug')
        pages.push({ name: file.replace(/\.md$/, ''), path, file: `${siteDir}/${file}` })
      }
      pages.push({ name: 'missing', path: '/:path(.*)*', file: join(nuxt.options.srcDir, 'shell/NotFound.vue') })
    })

    // ---------- What Vite has to know ----------
    addVitePlugin(markdownPages(isDev, () => nuxt.callHook('restart')), { prepend: true })
    addVitePlugin(dataLoaders())
    addVitePlugin(searchIndex(() => buildSearchIndex(made)))

    // ---------- In the finished build ----------
    if (isDev) {
      addDevServerHandler({
        route: '',
        handler: eventHandler((event) => {
          const target = getRequestHeader(event, 'accept')?.includes('text/html') && redirectFor(event.path.split('?')[0]!)
          if (!target) return
          setResponseHeader(event, 'Content-Type', 'text/html')
          return redirectPage(target)
        }),
      })
      return
    }

    nuxt.hook('build:before', () => checkLinks(files, new Set(addresses)))
    nuxt.hook('nitro:init', (nitro) => {
      nitro.options.prerender.routes = [...addresses, '/404', ...madeAddresses.map((x) => `/_data${x}.json`)]
      nitro.hooks.hook('prerender:done', async () => {
        const { publicDir } = nitro.options.output
        await Promise.all([writeRedirects(publicDir), writeFeed(publicDir, hostname), writeSitemap(publicDir, hostname, addresses)])
      })
    })
  },
})

/** Stops the build when a page links to one that doesn't exist. */
async function checkLinks(files: string[], addresses: Set<string>) {
  const dead: string[] = []
  const guides = readdirSync(`${siteDir}/modules/guides`).map((x) => `modules/guides/${x}`)
  for (const file of [...files, ...guides]) {
    const { links } = await renderMarkdown(readPage(file), file)
    for (const link of links) {
      const { pathname } = new URL(link, `http://site${addressOf(file)}`)
      if (!/\.(?!html|md)\w+$/.test(pathname) && !addresses.has(pathname)) dead.push(`${file}: ${link}`)
    }
  }
  if (dead.length) throw new Error(`These links lead nowhere:\n${dead.join('\n')}`)
}

function markdownPages(isDev: boolean, restart: () => void): Plugin {
  const seen = new Map<string, string>()
  const fileOf = (id: string) => (id.startsWith(`${siteDir}/`) && id.endsWith('.md') ? id.slice(siteDir.length + 1) : undefined)

  return {
    name: 'carbon:markdown',
    enforce: 'pre',
    // Nuxt also asks for the settings of each page. Ours are in the frontmatter. The answer can't have the name of the page:
    // the Vue plugin remembers one component for each file, and would forget the styles of the page.
    resolveId(id) {
      if (id.endsWith('.md?macro=true')) return NO_PAGE_META
    },
    async load(id) {
      if (id === NO_PAGE_META) return 'export default {}'
      const [path, query = ''] = id.split('?')
      if (!fileOf(path)) return
      // A tab that was open through a restart, or a <link> in the page, asks for the styles first. The Vue plugin would then read them from the Markdown.
      if (isDev && /^(direct&)?vue&/.test(query)) await (this.environment as DevEnvironment).transformRequest(path)
    },
    async transform(source, id) {
      const file = fileOf(id)
      if (!file) return
      const { code, page } = await markdownToVue(source, file)
      if (isDev) seen.set(file, JSON.stringify(page))
      return { code, map: null }
    },
    configureServer(server) {
      server.watcher.add(siteDir)
      const onList = (path: string) => path.replaceAll('\\', '/').startsWith(siteDir) && path.endsWith('.md') && restart()
      server.watcher.on('add', onList).on('unlink', onList)
    },
    async handleHotUpdate(update) {
      const file = fileOf(update.file)
      if (!file) return
      const { code, page } = await markdownToVue(await update.read(), file)
      // The Vue plugin reads the file again and has to get a component too.
      update.read = () => code
      if (!isPartial(file) && seen.get(file) !== JSON.stringify(page)) {
        update.server.ws.send({ type: 'full-reload' })
      }
    },
  }
}

function searchIndex(build: () => Promise<string>): Plugin {
  return {
    name: 'carbon:search',
    resolveId: (id) => (id === SEARCH_INDEX ? `\0${SEARCH_INDEX}` : undefined),
    async load(id, options) {
      if (id !== `\0${SEARCH_INDEX}`) return
      return `export default ${options?.ssr ? "''" : JSON.stringify(await build())}`
    },
  }
}
