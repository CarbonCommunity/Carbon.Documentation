import { onMounted, onUnmounted, reactive } from 'vue'
import { replaceAddress } from '../../lib/address'
import type { ServerEntry } from '../server/servers'

/** Where the panel is, kept in the address after the #: `#/1.2.3.4:28507/players/7656…` */
export interface Place {
  server: string
  section: string
  detail: string
}

export const place = reactive<Place>({ server: '', section: '', detail: '' })

function read() {
  const [server = '', section = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/')
  // The path of a file has slashes, which can arrive with or without encoding.
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text)
    } catch {
      return text
    }
  }
  Object.assign(place, { server: decode(server), section: decode(section), detail: rest.map(decode).join('/') })
}

export const hashOf = (...parts: string[]) => `#/${parts.filter(Boolean).map(encodeURIComponent).join('/')}`

/** `isReplacing` leaves no step to go back to, for picking things inside a section. */
export function go(parts: string[], isReplacing = false) {
  if (isReplacing) {
    replaceAddress(location.pathname + location.search + hashOf(...parts))
    read()
  } else location.hash = hashOf(...parts)
}

export function followAddress() {
  onMounted(() => {
    read()
    addEventListener('hashchange', read)
    addEventListener('popstate', read)
  })
  onUnmounted(() => {
    removeEventListener('hashchange', read)
    removeEventListener('popstate', read)
  })
}

/** The address of a server, with a number behind it when two entries share it. */
export function slugOf(entry: ServerEntry, list: ServerEntry[]) {
  if (entry.isDemo) return 'demo'
  // The first Control Panel saved servers before they had an address.
  const name = entry.saved.Address || 'unnamed'
  const twins = list.filter((x) => !x.isDemo && x.saved.Address === entry.saved.Address)
  const index = twins.findIndex((x) => x.key === entry.key)
  return index > 0 ? `${name}~${index + 1}` : name
}
