import type { FileMap } from './world-file'

/**
 * RustEdit keeps its wires, NPCs, loot and shops in the map under coded names. The code is the number of objects on
 * the map, so after adding or removing one its extension wouldn't find any of it. They have plain names while a map is
 * open here, and get the code for the number of objects it has when it is saved.
 */
const PLAIN = 'rustedit:'
const CODED = /^[A-Za-z0-9+/]{42,}={0,2}$/
const SALT = new TextEncoder().encode('Ivan Medvedev')
/** What is in them, for maps whose names no longer fit because something else changed the number of objects. */
const KINDS: Record<string, string> = { SerializedIOData: 'ioentitydata', SerializedNPCData: 'npcspawnpoints', AnchoredPathList: 'anchorpaths', SerializedAPCPathList: 'bradleypathpoints', SerializedLootableContainerData: 'lootcontainerdata', SerializedVendingContainerData: 'vendingdata', SerializedPathList: 'oceanpathpoints' }

export const isCoded = ({ name }: FileMap) => CODED.test(name) && name.length % 4 === 0

async function cipherOf(count: number) {
  const from = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(count)), 'PBKDF2', false, ['deriveBits'])
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: SALT, iterations: 1000 }, from, 384))
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-CBC', false, ['encrypt', 'decrypt'])
  return { key, how: { name: 'AES-CBC', iv: bits.slice(32) } }
}

function kindOf({ data }: FileMap) {
  const root = new TextDecoder().decode(data.subarray(0, 200)).match(/<(?!\?)(\w+)/)?.[1]
  return root && KINDS[root]
}

/** For a map that was just read. */
export async function openNames(maps: FileMap[], count: number) {
  if (!maps.some(isCoded)) return
  const { key, how } = await cipherOf(count)
  for (const map of maps) {
    if (!isCoded(map)) continue
    let name: string | undefined
    try {
      const coded = Uint8Array.from(atob(map.name), (x) => x.charCodeAt(0))
      name = new TextDecoder('utf-16le', { fatal: true }).decode(await crypto.subtle.decrypt(how, key, coded))
    } catch {
      // It was coded for another number of objects.
    }
    // A wrong code now and then gives letters too, only no sensible ones.
    if (!name || !/^[\x20-\x7e]+$/.test(name)) name = kindOf(map)
    if (name) map.name = PLAIN + name
  }
}

/** For a map about to be written. The maps that are given stay as they are. */
export async function closeNames(maps: FileMap[], count: number): Promise<FileMap[]> {
  if (!maps.some((x) => x.name.startsWith(PLAIN) || isCoded(x))) return maps
  const { key, how } = await cipherOf(count)
  return Promise.all(maps.map(async (map) => {
    // The coded ones are from a map kept in the browser before this was known.
    const name = map.name.startsWith(PLAIN) ? map.name.slice(PLAIN.length) : isCoded(map) ? kindOf(map) : undefined
    if (!name) return map
    const letters = Uint16Array.from(name, (x) => x.charCodeAt(0))
    const coded = new Uint8Array(await crypto.subtle.encrypt(how, key, letters))
    return { ...map, name: btoa(String.fromCharCode(...coded)) }
  }))
}
