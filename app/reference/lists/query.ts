import { useRouter } from 'vitepress'
import { onBeforeUnmount, onMounted } from 'vue'

/**
 * Keeps filters in the address, so a filtered list can be linked to.
 * `read` runs once the page is up and whenever the address changes from outside, such as Back or the site search.
 */
export function useQuery(read: (params: URLSearchParams) => void) {
  const router = useRouter()
  const previous = router.onAfterRouteChange ?? router.onAfterRouteChanged
  let page = ''

  const apply = () => {
    if (location.pathname === page) read(new URLSearchParams(location.search))
  }

  onMounted(() => {
    page = location.pathname
    router.onAfterRouteChange = async (to) => {
      await previous?.(to)
      apply()
    }
    apply()
  })

  onBeforeUnmount(() => {
    page = ''
    router.onAfterRouteChange = previous
  })

  /** `isStep` adds an entry to the history, so Back undoes it. */
  return function write(values: Record<string, string>, isStep = false) {
    if (!page || location.pathname !== page) return
    const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value))
    const search = params.size ? `?${params}` : ''
    if (search === location.search) return

    if (isStep) {
      history.replaceState({ scrollPosition: window.scrollY }, '')
      history.pushState({}, '', page + search)
    } else {
      history.replaceState(history.state, '', page + search)
    }
  }
}
