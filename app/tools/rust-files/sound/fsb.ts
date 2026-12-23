import type { Sound } from '../catalog'
import { type Packet, writeOgg } from './ogg'
import type { VorbisSetup } from './vorbis-setups'
import { writeWav } from './wav'

const MAGIC = 0x35425346 // "FSB5"
const PCM16 = 2
const VORBIS = 15
/** The kind of note on a sound that has the checksum of its Vorbis header. */
const VORBIS_NOTE = 11

/**
 * Turns what Unity stores for a sound into a file browsers play. Vorbis is kept as it is: its packets only
 * get back the headers that were left out.
 */
export async function decodeBank(bytes: Uint8Array, channels: number, frequency: number, setups: () => Promise<Map<number, VorbisSetup>>): Promise<Sound> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 68 || view.getUint32(0, true) !== MAGIC) {
    throw new Error('This sound is stored in a way that can’t be read here')
  }
  const headSize = view.getUint32(4, true) === 0 ? 64 : 60
  const soundsSize = view.getUint32(12, true)
  const namesSize = view.getUint32(16, true)
  const dataSize = view.getUint32(20, true)
  const codec = view.getUint32(24, true)
  // The first sound: one bit for notes, then its rate, channels, place and number of samples.
  const facts = view.getBigUint64(headSize, true)
  const samples = Number(facts >> 34n)
  const start = headSize + soundsSize + namesSize
  const data = bytes.subarray(start, start + dataSize)
  const about = { channels, frequency, length: samples / frequency }
  if (codec === PCM16) {
    return { ...about, type: 'audio/wav', bytes: writeWav(data.subarray(0, samples * channels * 2), channels, frequency) }
  }
  if (codec !== VORBIS) {
    throw new Error('This sound is packed in a way that can’t be played here')
  }
  let sum = 0
  for (let at = headSize + 8, hasMore = (facts & 1n) !== 0n; hasMore; ) {
    const note = view.getUint32(at, true)
    if (note >>> 25 === VORBIS_NOTE) {
      sum = view.getUint32(at + 4, true)
    }
    hasMore = (note & 1) !== 0
    at += 4 + ((note >>> 1) & 0xffffff)
  }
  const setup = (await setups()).get(sum)
  if (!setup) {
    throw new Error(`This sound was packed with settings that aren’t known here (${sum.toString(16)})`)
  }
  return { ...about, type: 'audio/ogg', bytes: writeOgg([...headers(channels, frequency, setup), ...audio(data, samples, setup.blocks)]) }
}

function headers(channels: number, frequency: number, { blocks, header }: VorbisSetup): Packet[] {
  const first = new Uint8Array(30)
  first.set([1, ...new TextEncoder().encode('vorbis')])
  first[11] = channels
  new DataView(first.buffer).setUint32(12, frequency, true)
  first[28] = blocks
  first[29] = 1
  const comment = new Uint8Array(16)
  comment.set([3, ...new TextEncoder().encode('vorbis')])
  comment[15] = 1
  return [first, comment, header].map((data) => ({ data, position: 0 }))
}

/** Every packet has its length in front. How far each one gets depends on its block and the one before it. */
function audio(data: Uint8Array, samples: number, blocks: number): Packet[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const short = 1 << (blocks & 15)
  const long = 1 << (blocks >> 4)
  const out: Packet[] = []
  let position = 0
  let before = 0
  for (let at = 0; at + 2 < data.length; ) {
    const length = view.getUint16(at, true)
    at += 2
    if (length === 0 || at + length > data.length) {
      break
    }
    const packet = data.subarray(at, at + length)
    at += length
    // The first bit is 0 for sound, and the second tells long blocks from short ones.
    const size = packet[0] & 2 ? long : short
    if (before) {
      position += (before + size) / 4
    }
    before = size
    out.push({ data: packet, position: Math.min(position, samples) })
  }
  return out
}
