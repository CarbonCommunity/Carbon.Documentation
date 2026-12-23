/** Samples of 16 bits as a .wav file. */
export function writeWav(samples: Uint8Array, channels: number, frequency: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length)
  const view = new DataView(out.buffer)
  const text = (at: number, value: string) => out.set(new TextEncoder().encode(value), at)
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, frequency, true)
  view.setUint32(28, frequency * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length, true)
  out.set(samples, 44)
  return out
}
