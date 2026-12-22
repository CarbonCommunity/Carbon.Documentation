import { type ClipData, type ClipTrack, crc32 } from '../unity/clip'
import { Records } from './binary'

const MAGIC = 0x504c4346 // "FCLP"
const VERSION = 2
const KEYS = 2
const KINDS: Record<number, { kind: ClipTrack['kind']; size: number } | undefined> = {
  0: { kind: 'position', size: 3 },
  1: { kind: 'rotation', size: 4 },
  3: { kind: 'scale', size: 3 },
}

/** An animation clip: for each bone a value per frame, or a single one when it doesn't move. */
export function decodeClip(bytes: Uint8Array): { name: string; clip: ClipData } {
  const r = new Records(bytes)
  if (r.u32(0) !== MAGIC || r.u16(4) !== VERSION) {
    throw new Error('This Ferrite client stores its animations in a way that can’t be read here')
  }
  const samples = Math.max(2, r.i32(32))
  const curves = r.section(48)
  const values = r.section(64).offset
  const strings = r.section(96).offset
  const text = (at: number, length: number) => r.text(strings + at, strings + at + length)
  const tracks: ClipTrack[] = []
  for (let i = 0; i < curves.count; i++) {
    const at = curves.offset + i * 20
    const target = KINDS[r.u8(at + 8)]
    const own = r.i32(at + 16)
    if (!target || r.u8(at + 9) !== target.size || r.u16(at + 10) & KEYS || own < 1) {
      continue
    }
    const first = values + r.i32(at + 12) * 4
    const track = new Float32Array(samples * target.size)
    for (let s = 0; s < samples; s++) {
      for (let c = 0; c < target.size; c++) {
        track[s * target.size + c] = r.f32(first + (Math.min(s, own - 1) * target.size + c) * 4)
      }
    }
    tracks.push({ path: crc32(text(r.i32(at), r.i32(at + 4))), kind: target.kind, values: track })
  }
  return { name: text(r.i32(112), r.i32(116)), clip: { duration: r.f32(24), samples, tracks } }
}
