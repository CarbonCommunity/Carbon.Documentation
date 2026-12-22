import { defineNuxtPlugin, preloadRouteComponents } from '#app'
import type { useRouter } from 'vue-router'
import { scrolling } from '../lib/scroll'

/** Whether a link leads to a page of this site, and not to a file or away from it. */
function targetOf(link: HTMLAnchorElement) {
  if (link.hasAttribute('download') || link.hasAttribute('target') || !link.getAttribute('href')) return
  const url = new URL(link.href, link.baseURI)
  if (url.origin === location.origin && !/\.(?!html$)\w+$/.test(url.pathname)) return url
}

/** Links in Markdown and in components are plain <a> tags. This opens them without loading the site again. */
export default defineNuxtPlugin((nuxtApp) => {
  const router = nuxtApp.$router as ReturnType<typeof useRouter>
  const isPage = (url: URL) => router.resolve(url.pathname).name !== 'missing'

  addEventListener(
    'click',
    async (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
      if (!(event.target instanceof Element) || event.target.closest('button')) return
      const link = event.target.closest<HTMLAnchorElement>('a')
      const url = link && targetOf(link)
      if (!url || !isPage(url)) return
      event.preventDefault()

      const isSamePage = url.pathname === location.pathname && url.search === location.search
      const oldURL = location.href
      scrolling.isSmooth = isSamePage && link.classList.contains('header-anchor')
      const place = { ...router.resolve(url.pathname + url.search + url.hash), force: true }
      if (isSamePage && url.hash === location.hash) await router.replace(place)
      else await router.push(place)
      // The router changes the address quietly, but some components listen for this.
      if (isSamePage && url.hash !== new URL(oldURL).hash) dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: url.href }))
    },
    { capture: true }
  )

  // ---------- Load pages before they are opened ----------

  const connection = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  if (connection?.saveData || /2g/.test(connection?.effectiveType ?? '')) return

  const whenIdle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200))
  const known = new Set<string>()
  const waiting: string[] = []
  let isBusy = false

  async function next() {
    const path = waiting.shift()
    isBusy = path !== undefined
    if (path === undefined) return
    if (router.resolve(path).params.slug) {
      const link = document.createElement('link')
      Object.assign(link, { rel: 'prefetch', as: 'fetch', crossOrigin: 'anonymous', href: `/_data${path}.json` })
      document.head.append(link)
    }
    await preloadRouteComponents(path, router).catch(() => {})
    whenIdle(next)
  }

  const seen = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue
      seen.unobserve(target)
      const url = targetOf(target as HTMLAnchorElement)
      if (!url || known.has(url.pathname) || !isPage(url)) continue
      known.add(url.pathname)
      waiting.push(url.pathname)
      if (!isBusy) {
        isBusy = true
        whenIdle(next)
      }
    }
  })

  const watchLinks = () => {
    whenIdle(() => {
      seen.disconnect()
      known.add(location.pathname)
      for (const link of document.querySelectorAll<HTMLAnchorElement>('#__nuxt a[href]')) seen.observe(link)
    })
  }
  nuxtApp.hook('app:mounted', watchLinks)
  nuxtApp.hook('page:finish', watchLinks)
})
