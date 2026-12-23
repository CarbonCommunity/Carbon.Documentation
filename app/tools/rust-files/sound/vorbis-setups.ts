import file from './vorbis-setups.bin?url'

export interface VorbisSetup {
  /** The sizes of short and long blocks, the way Vorbis' first header has them. */
  blocks: number
  header: Uint8Array
}

let setups: Promise<Map<number, VorbisSetup>> | undefined

/** The headers Unity leaves out of its sounds, by their checksum. Made by scripts/make-vorbis-setups.mjs. */
export function vorbisSetups(): Promise<Map<number, VorbisSetup>> {
  setups ??= load().catch((ex) => {
    setups = undefined
    throw ex
  })
  return setups
}

async function load() {
  const response = await fetch(file)
  if (!response.ok) {
    throw new Error('The part that plays sounds didn’t load')
  }
  return readSetups(new Uint8Array(await response.arrayBuffer()))
}

export function readSetups(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = new Map<number, VorbisSetup>()
  for (let at = 0; at < bytes.length; ) {
    const length = view.getUint16(at + 4, true)
    out.set(view.getUint32(at, true), { blocks: view.getUint8(at + 6), header: bytes.slice(at + 8, at + 8 + length) })
    at += 8 + length
  }
  return out
}
