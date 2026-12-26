import { nextTick, onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { replaceAddress } from '../../lib/address'

/**
 * Keeps filters in the address, so a filtered list can be linked to.
 * `read` runs once the page is up and whenever the address changes from outside, such as Back or the site search.
 */
export function useQuery(read: (params: URLSearchParams) => void) {
  const router = useRouter()
  let page = ''
  let isOwn = false

  const apply = () => {
    if (location.pathname === page) read(new URLSearchParams(location.search))
  }

  const stop = router.afterEach(() => {
    if (page && !isOwn) nextTick(apply)
  })

  onMounted(() => {
    page = location.pathname
    apply()
  })

  onBeforeUnmount(() => {
    page = ''
    stop()
  })

  /** `isStep` adds an entry to the history, so Back undoes it. */
  return function write(values: Record<string, string>, isStep = false) {
    if (!page || location.pathname !== page) return
    const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value))
    const search = params.size ? `?${params}` : ''
    if (search === location.search) return

    if (isStep) {
      isOwn = true
      router.push({ path: page, query: Object.fromEntries(params), force: true, state: { keepScroll: true } }).finally(() => (isOwn = false))
    } else {
      replaceAddress(page + search)
    }
  }
}
