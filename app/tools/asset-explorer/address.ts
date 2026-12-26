import { onMounted, onUnmounted, reactive } from 'vue'
import { replaceAddress } from '../../lib/address'
import { type Section, SECTIONS } from './kinds'

/** What is open, kept in the address after the #: `#/cui/assets/icons/add.png`. A folder ends with a slash. */
export const place = reactive({ section: 'cui' as Section, folder: '', asset: '' })

function read() {
  let text = location.hash.replace(/^#\/?/, '')
  try {
    text = decodeURIComponent(text)
  } catch {
    // Typed by hand with a % in it: taken as it is.
  }
  const cut = text.indexOf('/')
  const section = cut < 0 ? text : text.slice(0, cut)
  const path = cut < 0 ? '' : text.slice(cut + 1).toLowerCase()
  place.section = SECTIONS.find((x) => x.id === section)?.id ?? 'cui'
  if (path.endsWith('/') || !path) Object.assign(place, { folder: path, asset: '' })
  else {
    // An asset from inside the open folder leaves that open.
    if (!path.startsWith(place.folder)) place.folder = ''
    place.asset = path
  }
}

const hashOf = (section: Section, path: string) => `#/${section}/${path.split('/').map(encodeURIComponent).join('/')}`

export function openSection(section: Section) {
  location.hash = hashOf(section, '')
}

export function openFolder(path: string) {
  location.hash = hashOf(place.section, path)
}

/** Looking through assets leaves no steps to go back through. */
export function openAsset(path: string) {
  const { section, folder } = place
  replaceAddress(location.pathname + location.search + hashOf(section, path || folder))
  Object.assign(place, { asset: path })
}

/** To send to someone, so out of the app it leads to the site. */
export const linkTo = (section: Section, path: string) => (location.protocol.startsWith('http') ? location.origin : 'https://carbonmod.gg') + location.pathname + hashOf(section, path)

export function followAddress() {
  onMounted(() => {
    read()
    addEventListener('hashchange', read)
  })
  onUnmounted(() => removeEventListener('hashchange', read))
}
