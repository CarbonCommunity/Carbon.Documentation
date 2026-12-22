/**
 * A server is known by its ID: the first 20 bytes of the SHA-256 of its public key, in base32.
 * It proves the ID is its own by signing what the relay sends it.
 */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'
export const KEY_LENGTH = 65
export const SIGNATURE_LENGTH = 64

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

/** What a server signs to connect: this text, its ID and the relay's random bytes. */
export function serverProof(id: string, nonce: Uint8Array) {
  const text = new TextEncoder().encode(`carbon-relay-1 connect ${id} `)
  const proof = new Uint8Array(text.length + nonce.length)
  proof.set(text)
  proof.set(nonce, text.length)
  return proof
}

/** `answer` is the public key followed by the signature. */
export async function isServer(id: string, nonce: Uint8Array, answer: Uint8Array) {
  if (answer.length !== KEY_LENGTH + SIGNATURE_LENGTH) return false
  const publicKey = answer.slice(0, KEY_LENGTH)
  if ((await idOf(publicKey)) !== id) return false
  try {
    const key = await crypto.subtle.importKey('raw', publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, answer.slice(KEY_LENGTH), serverProof(id, nonce))
  } catch {
    return false
  }
}
