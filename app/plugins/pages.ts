import { defineNuxtPlugin } from '#app'
import { useRouter } from 'vue-router'
import type { PageData } from '../lib/page-data'

interface MadePage extends Omit<PageData, 'frontmatter' | 'file'> {
  source?: string
}

/** Puts what a page says about itself on its route, before the page shows. */
export default defineNuxtPlugin({
  name: 'carbon:pages',
  setup(nuxtApp) {
    const router = nuxtApp.$router as ReturnType<typeof useRouter>

    // Each page has one address: /owners/ for a folder, /owners/install for a page in it.
    router.beforeEach((to) => {
      const record = to.matched.at(-1)
      if (!record) return
      let path = to.path
      if (record.name === 'missing') path = path.replace(/(^|\/)index(\.html)?$/, '$1').replace(/\.html$/, '')
      else if (record.path.endsWith('/') !== path.endsWith('/')) path = record.path.endsWith('/') ? `${path}/` : path.slice(0, -1)
      if (!path || path === to.path || router.resolve(path).name === 'missing') return
      const target = { path, query: to.query, hash: to.hash, replace: true }
      // A host without a redirect for this answers with 404.html, which is no start for another page.
      if (import.meta.client && nuxtApp.isHydrating && !nuxtApp.payload.path) {
        location.replace(router.resolve(target).href)
        return new Promise<false>(() => {})
      }
      return target
    })

    router.beforeResolve(async (to) => {
      const component = to.matched.at(-1)?.components?.default as { page?: PageData } | undefined
      const page = component?.page
      if (!page || !to.params.slug) {
        to.meta.page = page
        return
      }

      // A page made from data. It's in the HTML of the first page, and in a file of its own for the next ones.
      const address = `/_data${to.path}.json`
      try {
        const data = (nuxtApp.payload.data[address] as MadePage | undefined) ?? (await $fetch<MadePage>(address))
        if (import.meta.server) nuxtApp.payload.data[address] = data
        const { source, ...own } = data
        to.meta.page = { ...page, ...own, frontmatter: { ...page.frontmatter, source } }
      } catch (error) {
        if ((error as { statusCode?: number }).statusCode !== 404) throw error
        return { name: 'missing', params: { path: to.path.slice(1).split('/') }, replace: true }
      }
    })

    if (import.meta.server) {
      nuxtApp.hook('app:rendered', ({ ssrContext }) => {
        if (!ssrContext || router.currentRoute.value.name !== 'missing') return
        // 404.html is shown at any address, so it can't say which one it was made for.
        if (import.meta.prerender) delete ssrContext.payload.path
        else ssrContext.event.node.res.statusCode = 404
      })
    }
  },
})
