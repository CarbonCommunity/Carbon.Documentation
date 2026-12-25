/**
 * Keys that prove who someone is. A server has one and its ID is made from the public half.
 * This browser makes one for every server, and signs in with it after Steam said once who uses it.
 */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'
const CURVE = { name: 'ECDSA', namedCurve: 'P-256' }
const SIGNING = { name: 'ECDSA', hash: 'SHA-256' }

const encode = (text: string) => new TextEncoder().encode(text)

/** Base64 as it can be part of an address. */
export const toText = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const fromText = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (x) => x.charCodeAt(0))

export const createNonce = () => toText(crypto.getRandomValues(new Uint8Array(32)))
export const hashText = async (text: string) => toText(new Uint8Array(await crypto.subtle.digest('SHA-256', encode(text))))

/** The ID of the server that has this public key. */
export async function idOf(publicKey: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', publicKey)).subarray(0, 20)
  let id = ''
  let bits = 0
  let value = 0
  for (const byte of hash) {
    value = (value << 8) | byte
    for (bits += 8; bits >= 5; bits -= 5) id += ALPHABET[(value >>> (bits - 5)) & 31]
    value &= (1 << bits) - 1
  }
  return id
}

/** The ID of the server that signed this text, or null when the signature isn't by this key. */
export async function signerOf(publicKey: string, text: string, signature: string) {
  try {
    const raw = fromText(publicKey)
    const key = await crypto.subtle.importKey('raw', raw, CURVE, false, ['verify'])
    return (await crypto.subtle.verify(SIGNING, key, fromText(signature), encode(text))) ? await idOf(raw) : null
  } catch {
    return null
  }
}

export interface DeviceKey {
  /** The public half, as text. */
  id: string
  sign(text: string): Promise<string>
}

const DATABASE = 'carbon-panel'
const STORE = 'device-keys'
/** For private windows that refuse storage. The keys then last until the page closes. */
const unsaved = new Map<string, CryptoKeyPair>()

function run<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => Promise<T>) {
  const opening = indexedDB.open(DATABASE, 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE)
  const database = await run(opening)
  try {
    return await use(database.transaction(STORE, mode).objectStore(STORE))
  } finally {
    database.close()
  }
}

/** The browser keeps the private half and never shows it, not even to this page. */
const createPair = () => crypto.subtle.generateKey(CURVE, false, ['sign', 'verify'])

async function pairFor(serverId: string) {
  const known = unsaved.get(serverId)
  if (known) return known
  const fresh = await createPair()
  try {
    return await withStore('readwrite', async (store) => {
      // Another tab can have made one in the meantime.
      const saved = (await run(store.get(serverId))) as CryptoKeyPair | undefined
      if (!saved) await run(store.put(fresh, serverId))
      return saved ?? fresh
    })
  } catch {
    unsaved.set(serverId, fresh)
    return fresh
  }
}

/** This browser's key for a server, made the first time. */
export async function deviceKey(serverId: string): Promise<DeviceKey> {
  const pair = await pairFor(serverId)
  return {
    id: toText(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    sign: async (text) => toText(new Uint8Array(await crypto.subtle.sign(SIGNING, pair.privateKey, encode(text)))),
  }
}

/** Every server then takes this browser for a new one. */
export async function forgetKeys() {
  unsaved.clear()
  await withStore('readwrite', (store) => run(store.clear())).catch(() => {})
}

/** Whether some server may know this browser. */
export const hasKeys = () => withStore('readonly', (store) => run(store.count())).then((count) => count + unsaved.size > 0, () => unsaved.size > 0)

/** What the server's owner sees next to a signed-in browser. */
export function deviceName() {
  const agent = navigator.userAgent
  const browser = /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser'
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : ''
  return system ? `${browser} on ${system}` : browser
}
