import type { Sound } from '../catalog'
import { writeWav } from '../sound/wav'
import { Records } from './binary'

const MAGIC = 0x4c434146 // "FACL"
const PCM16 = 1
const VORBIS = 2

/** A sound the way the cook leaves it: an Ogg file, or plain samples. */
export function decodeSound(bytes: Uint8Array): Sound {
  const r = new Records(bytes)
  if (r.u32(0) !== MAGIC || r.u16(4) !== 1) {
    throw new Error('This Ferrite client stores its sounds in a way that can’t be read here')
  }
  const channels = r.i32(32)
  const frequency = r.i32(36)
  const { offset, count } = r.section(56)
  const data = bytes.subarray(offset, offset + count)
  const about = { channels, frequency, length: Number(r.i64(24)) / frequency }
  switch (r.u8(40)) {
    case PCM16:
      return { ...about, type: 'audio/wav', bytes: writeWav(data, channels, frequency) }
    case VORBIS:
      return { ...about, type: 'audio/ogg', bytes: data }
    default:
      throw new Error('This sound is packed in a way that can’t be played here')
  }
}
