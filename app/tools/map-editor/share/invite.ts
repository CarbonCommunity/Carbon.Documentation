import { idOf } from '../../server/keys'

const PAGE = 'https://carbonmod.gg/tools/map-editor/'
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'
const encode = (text: string) => new TextEncoder().encode(text)

/** What an invite link has after its #. The browser never sends that part to the site. */
export const createToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => ALPHABET[x & 31]).join('')

export const linkOf = (token: string) => `${location.protocol.startsWith('http') ? location.origin + location.pathname : PAGE}#join=${token}`

/** The token in a link, in the part after the #, or by itself. */
export const tokenIn = (text: string) => /(?:#join=|^)([a-z2-7]{32})$/.exec(text.trim())?.[1] ?? null

/** Where people with this token meet. The token can't be worked out from it. */
export const roomOf = (token: string) => idOf(encode(`carbon-map room ${token}`))

/** The relay passes on what this locks, and only those with the link can open it. */
export async function lockOf(token: string) {
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encode(`carbon-map key ${token}`)), 'AES-GCM', false, ['encrypt', 'decrypt'])
  return {
    async close(value: unknown) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encode(JSON.stringify(value))))
      const out = new Uint8Array(12 + locked.length)
      out.set(iv)
      out.set(locked, 12)
      return out
    },
    async open(data: Uint8Array<ArrayBuffer>): Promise<unknown> {
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12))))
    },
  }
}
export type Lock = Awaited<ReturnType<typeof lockOf>>
