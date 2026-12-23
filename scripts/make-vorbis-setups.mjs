/**
 * Writes app/tools/rust-files/sound/vorbis-setups.bin. Unity's sounds are Vorbis without the header that describes how
 * they were packed, only its checksum. Those headers are the ones the free libvorbis encoder writes, so this encodes
 * silence at every quality and keeps the headers Rust's sounds ask for. Needs ffmpeg.
 *
 *   node scripts/make-vorbis-setups.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'

const WANTED = new Set(
  '29d547a7 3660a305 41e240a0 4bb2e8cf 69ef6302 6a5436bf 6b88bd52 6d39bf3e 782ee3ee 7d6d597b 8474b3b 84199294 a4f666fc b6b3868b b720b682 be82e3b1 d6e0bbd4 d8220d13 dddcadec f20a3571'.split(' ')
)
const OUT = new URL('../app/tools/rust-files/sound/vorbis-setups.bin', import.meta.url)

const jobs = []
for (const rate of [44100, 48000, 24000, 22050]) {
  for (const channels of ['mono', 'stereo']) {
    for (let quality = -10; quality <= 100; quality++) jobs.push([rate, channels, quality / 10])
  }
}

function encode([rate, channels, quality]) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-f', 'lavfi', '-i', `anullsrc=r=${rate}:cl=${channels}`, '-t', '0.05', '-c:a', 'libvorbis', '-q:a', String(quality), '-f', 'ogg', '-']
    const chunks = []
    const child = spawn('ffmpeg', args)
    child.on('error', reject)
    child.stdout.on('data', (x) => chunks.push(x))
    child.on('close', () => resolve(packetsOf(Buffer.concat(chunks))))
  })
}

function packetsOf(ogg) {
  const packets = []
  let parts = []
  for (let at = 0; at + 27 <= ogg.length; ) {
    const count = ogg[at + 26]
    let body = at + 27 + count
    for (const length of ogg.subarray(at + 27, at + 27 + count)) {
      parts.push(ogg.subarray(body, body + length))
      body += length
      if (length < 255) {
        packets.push(Buffer.concat(parts))
        parts = []
      }
    }
    at = body
  }
  return packets
}

const found = new Map()
await Promise.all(
  Array.from({ length: 10 }, async () => {
    while (jobs.length) {
      const [identification, , setup] = await encode(jobs.pop())
      if (!setup) continue
      const sum = crc32(setup)
      // The checksum, the sizes of its two kinds of blocks the way the first header has them, and the header.
      if (WANTED.has(sum.toString(16)) && !found.has(sum)) found.set(sum, { blocks: identification[28], setup })
    }
  })
)

const out = []
for (const [sum, { blocks, setup }] of [...found].sort(([a], [b]) => a - b)) {
  const head = Buffer.alloc(8)
  head.writeUInt32LE(sum, 0)
  head.writeUInt16LE(setup.length, 4)
  head.writeUInt8(blocks, 6)
  out.push(head, setup)
}
writeFileSync(OUT, Buffer.concat(out))
const missing = [...WANTED].filter((x) => !found.has(parseInt(x, 16)))
console.log(`${found.size} of ${WANTED.size} headers${missing.length ? `, without ${missing.join(', ')}` : ''}`)
console.log([...found].map(([s, x]) => s.toString(16) + ':' + x.blocks.toString(16)).join(' '))
