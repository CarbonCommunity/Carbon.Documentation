import { computed, onUnmounted } from 'vue'
import { useRoute as useCurrentRoute, useRouter } from 'vue-router'
import { useNuxtApp } from '#app'
import type { PageData } from './page-data'

export type { PageData }

declare module 'vue-router' {
  interface RouteMeta {
    page?: PageData
  }
}

export const MISSING: PageData = { title: '404', description: 'Not Found', frontmatter: { layout: 'missing' }, file: '404.md' }

export const useRoute = useCurrentRoute

/** What the page that is open says about itself. */
export function useData() {
  const route = useCurrentRoute()
  const page = computed(() => route.meta.page ?? MISSING)
  return { page, frontmatter: computed(() => page.value.frontmatter), params: computed(() => page.value.params) }
}

/** Opens an address of this site, also when it is the one that is open. */
export function useGo() {
  const router = useRouter()
  return (href: string) => router.push({ ...router.resolve(href), force: true })
}

/** Runs once another page is on screen. */
export function onContentUpdated(run: () => void) {
  onUnmounted(useNuxtApp().hook('page:finish', run))
}

/**
 * Changes the address without opening anything. The router keeps its own copy of the address in the history
 * and would bring back the old one on the way back, so that is changed too.
 */
export function replaceAddress(address: string) {
  history.replaceState({ ...history.state, current: address }, '', address)
}
