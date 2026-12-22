import { DEMO_PLUGINS } from './content'

export const PROTOCOL = 127
const encoder = new TextEncoder()

/** Values as .NET's BinaryWriter puts them down, which is what a recording is made of. */
class Sheet {
  private readonly parts: Uint8Array[] = []

  private number(size: number, set: (view: DataView) => void) {
    const part = new Uint8Array(size)
    set(new DataView(part.buffer))
    this.parts.push(part)
  }

  byte = (value: number) => this.number(1, (x) => x.setUint8(0, value))
  int = (value: number) => this.number(4, (x) => x.setInt32(0, value, true))
  long = (value: number) => this.number(8, (x) => x.setBigUint64(0, BigInt(Math.round(value)), true))
  double = (value: number) => this.number(8, (x) => x.setFloat64(0, value, true))

  text(value: string) {
    const bytes = encoder.encode(value)
    for (let length = bytes.length; ; length >>= 7) {
      this.byte(length > 127 ? (length & 127) | 128 : length)
      if (length <= 127) break
    }
    this.parts.push(bytes)
  }

  zeros(count: number) {
    for (let i = 0; i < count; i++) this.int(0)
  }

  stream() {
    return new Blob(this.parts as BlobPart[]).stream()
  }
}

const METHODS = ['OnServerInitialized', 'OnPlayerConnected', 'OnEntityTakeDamage', 'CanBuild', 'OnTick', 'SaveData', 'BuildInterface', 'OnItemPickup']

/** A recording of the demo server that the profiler can open, `seconds` long. */
export async function recordingFile(seconds: number) {
  const total = seconds * 1_000_000
  const assemblies = [
    { name: 'Assembly-CSharp', type: 0, share: 0.61, calls: 41_200 },
    { name: 'Carbon.Common', type: 0, share: 0.07, calls: 18_900 },
    ...DEMO_PLUGINS.map((plugin, i) => ({ name: plugin.name, type: 1, share: 0.09 / (i + 1), calls: Math.round(6400 / (i + 1)) })),
  ].map((x) => ({ ...x, calls: x.calls * seconds }))

  const sheet = new Sheet()
  sheet.int(PROTOCOL)
  sheet.double(seconds)
  sheet.byte(0)
  sheet.int(0)

  sheet.int(assemblies.length)
  for (const assembly of assemblies) {
    sheet.long(total * assembly.share)
    sheet.double(assembly.share * 100)
    sheet.long(0)
    sheet.long(assembly.calls)
    sheet.long(assembly.calls * 48)
    sheet.text(assembly.name)
    sheet.text(assembly.name)
    sheet.text(assembly.name)
    sheet.int(assembly.type)
    sheet.byte(0)
    sheet.zeros(4)
  }

  sheet.int(assemblies.length * METHODS.length)
  assemblies.forEach((assembly, index) => {
    METHODS.forEach((method, i) => {
      const share = assembly.share / 2 ** (i + 1)
      const calls = assembly.calls / 2 ** (i + 1)
      sheet.long(total * share)
      sheet.double(share * 100)
      sheet.long(total * share * 0.7)
      sheet.double(share * 70)
      sheet.long(calls)
      sheet.long(calls * 48)
      sheet.long(calls * 32)
      sheet.long(0)
      sheet.long(0)
      sheet.text(`${assembly.name}::${method}`)
      sheet.int(index)
      sheet.byte(0)
      sheet.zeros(7)
    })
  })

  const classes = [
    ['System.String', 34],
    ['System.Object[]', 88],
    ['System.Collections.Generic.List`1', 40],
    ['UnityEngine.Vector3[]', 124],
  ] as const
  sheet.int(classes.length)
  classes.forEach(([name, size], i) => {
    const count = (9000 / (i + 1)) * seconds
    sheet.long(count)
    sheet.long(count * size)
    sheet.int(size)
    sheet.int(i + 1)
    sheet.text(name)
    sheet.int(i)
    sheet.byte(0)
    sheet.zeros(2)
  })

  sheet.long(Math.max(1, seconds / 20))
  sheet.long(seconds * 1800)
  sheet.byte(0)
  sheet.zeros(2)

  const zipped = sheet.stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(zipped).arrayBuffer())
}
