/** An animation clip's curves, sampled at even steps: one value set per step, for each animated bone. */
export interface ClipData {
  duration: number
  /** Samples per track, the first at 0 and the last at `duration`. */
  samples: number
  tracks: ClipTrack[]
}

export interface ClipTrack {
  /** CRC-32 of the bone's path below the animated object, as Unity stores it. */
  path: number
  kind: 'position' | 'rotation' | 'scale'
  /** xyz per sample, or xyzw for rotations. */
  values: Float32Array
}

const KINDS: Record<number, { kind: ClipTrack['kind'] | null; size: number }> = {
  1: { kind: 'position', size: 3 },
  2: { kind: 'rotation', size: 4 },
  3: { kind: 'scale', size: 3 },
  // Angles in degrees.
  4: { kind: 'rotation', size: 3 },
}
const CLASS_TRANSFORM = 4
const SAMPLE_RATE = 30

/**
 * Reads a generic (not humanoid) AnimationClip. Its curves come in three groups, numbered through:
 * streamed (cubic pieces that start at any time), dense (a value per frame) and constant.
 */
export function decodeClip(clip: any): ClipData | null {
  const data = clip.m_MuscleClip?.m_Clip?.data
  const bindings: any[] = clip.m_ClipBindingConstant?.genericBindings ?? []
  if (!data || bindings.length === 0) {
    return null
  }
  const start: number = clip.m_MuscleClip.m_StartTime
  const duration: number = clip.m_MuscleClip.m_StopTime - start
  const samples = Math.max(2, Math.round(duration * SAMPLE_RATE) + 1)
  // On and off ones are counted by themselves, but come right after the others.
  const streamedCount: number = data.m_StreamedClip.curveCount + (data.m_StreamedClip.discreteCurveCount ?? 0)
  const dense = data.m_DenseClip
  const constant: Float32Array = data.m_ConstantClip.data
  const count = streamedCount + dense.m_CurveCount + constant.length
  /** Every curve's value at every sample. */
  const values = new Float32Array(count * samples)
  const timeOf = (sample: number) => start + (duration * sample) / (samples - 1)

  // Streamed: at each time, new cubic coefficients for the curves that change there.
  const words: Uint32Array = data.m_StreamedClip.data
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const pieces = new Float32Array(streamedCount * 5)
  let position = 0
  for (let s = 0; s < samples; s++) {
    const time = timeOf(s)
    while (position < words.length && floats[position] <= time) {
      const pieceStart = floats[position]
      const keys = words[position + 1]
      position += 2
      for (let k = 0; k < keys; k++, position += 5) {
        const at = words[position] * 5
        pieces[at] = pieceStart
        pieces.set(floats.subarray(position + 1, position + 5), at + 1)
      }
    }
    for (let c = 0; c < streamedCount; c++) {
      const at = c * 5
      const d = pieces[at + 4]
      // The first piece starts at minus infinity and is flat.
      const t = Number.isFinite(pieces[at]) ? time - pieces[at] : 0
      values[c * samples + s] = ((pieces[at + 1] * t + pieces[at + 2]) * t + pieces[at + 3]) * t + d
    }
    for (let c = 0; c < dense.m_CurveCount; c++) {
      const frame = Math.min(Math.max((time - dense.m_BeginTime) * dense.m_SampleRate, 0), dense.m_FrameCount - 1)
      const low = Math.floor(frame)
      const high = Math.min(low + 1, dense.m_FrameCount - 1)
      const a = dense.m_SampleArray[low * dense.m_CurveCount + c]
      const b = dense.m_SampleArray[high * dense.m_CurveCount + c]
      values[(streamedCount + c) * samples + s] = a + (b - a) * (frame - low)
    }
    for (let c = 0; c < constant.length; c++) {
      values[(streamedCount + dense.m_CurveCount + c) * samples + s] = constant[c]
    }
  }

  const tracks: ClipTrack[] = []
  let curve = 0
  for (const binding of bindings) {
    const { kind, size } = (binding.typeID === CLASS_TRANSFORM && KINDS[binding.attribute]) || { kind: null, size: 1 }
    if (kind && curve + size <= count) {
      const track = new Float32Array(samples * size)
      for (let s = 0; s < samples; s++) {
        for (let i = 0; i < size; i++) {
          track[s * size + i] = values[(curve + i) * samples + s]
        }
      }
      tracks.push({ path: binding.path, kind, values: kind === 'rotation' && size === 3 ? turnsOf(track) : track })
    }
    curve += size
  }
  return { duration, samples, tracks }
}

/** Unity turns around Z first, then X, then Y. */
export function quaternionOf(x: number, y: number, z: number): [number, number, number, number] {
  const [sx, sy, sz] = [x, y, z].map((a) => Math.sin((a * Math.PI) / 360))
  const [cx, cy, cz] = [x, y, z].map((a) => Math.cos((a * Math.PI) / 360))
  return [cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz]
}

/** Angles in degrees as quaternions. */
export function turnsOf(angles: Float32Array): Float32Array {
  const out = new Float32Array((angles.length / 3) * 4)
  for (let i = 0; i * 3 < angles.length; i++) {
    out.set(quaternionOf(angles[i * 3], angles[i * 3 + 1], angles[i * 3 + 2]), i * 4)
  }
  return out
}

/** One clip that plays these one after another. Only what moves in all of them. */
export function joinClips(clips: ClipData[]): ClipData {
  const [first, ...rest] = clips
  const same = (a: ClipTrack) => (b: ClipTrack) => a.path === b.path && a.kind === b.kind
  // The last sample of a clip is where the next one starts.
  const samples = clips.reduce((sum, x) => sum + x.samples - 1, 1)
  const tracks = first.tracks.flatMap((track) => {
    const parts = clips.map((x) => x.tracks.find(same(track)))
    if (rest.length === 0 || parts.some((x) => !x)) {
      return rest.length === 0 ? [track] : []
    }
    const size = track.values.length / first.samples
    const values = new Float32Array(samples * size)
    let at = 0
    for (const part of parts) {
      values.set(part!.values, at)
      at += part!.values.length - size
    }
    return [{ ...track, values }]
  })
  return { duration: clips.reduce((sum, x) => sum + x.duration, 0), samples, tracks }
}

/** The hash Unity knows bone paths by. */
export function crc32(text: string) {
  let crc = ~0
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return ~crc >>> 0
}
