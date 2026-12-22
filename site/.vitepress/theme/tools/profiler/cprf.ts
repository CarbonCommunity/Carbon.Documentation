/**
 * Reads the .cprf files Carbon's profiler writes (MonoProfiler.IO.cs): gzip around the output of a .NET BinaryWriter.
 * Times are microseconds, sizes are bytes.
 */
export const PROTOCOL = 127

export type AssemblyKind = 'assembly' | 'plugin' | 'module' | 'extension' | 'harmony'
const KINDS: readonly AssemblyKind[] = ['assembly', 'plugin', 'module', 'extension', 'harmony']

export interface AssemblyRecord {
  /** Name of the compiled assembly */
  id: string
  /** Has a number behind it when the same plugin was loaded more than once */
  name: string
  /** The same for every load of a plugin */
  baseName: string
  kind: AssemblyKind
  /** Spent in its own methods and in code they call that isn't recorded itself */
  time: number
  calls: number
  memory: number
  exceptions: number
}

export interface MethodRecord {
  name: string
  /** Position in `assemblies`, or -1 */
  assembly: number
  time: number
  ownTime: number
  calls: number
  memory: number
  ownMemory: number
  exceptions: number
  ownExceptions: number
}

export interface TypeRecord {
  name: string
  count: number
  memory: number
  /** Size of one object without what it points to */
  instanceSize: number
}

export interface Recording {
  /** Seconds */
  duration: number
  /**
   * The game can save the difference between two recordings. Every number is then
   * "first minus second", and `duration` is the difference in length.
   */
  isDifference: boolean
  assemblies: AssemblyRecord[]
  methods: MethodRecord[]
  types: TypeRecord[]
  gc: { count: number; time: number }
}

export type CprfProblem = 'not-a-recording' | 'damaged' | 'other-version' | 'too-large' | 'unsupported-browser'

export class CprfError extends Error {
  constructor(
    readonly problem: CprfProblem,
    message: string
  ) {
    super(message)
    this.name = 'CprfError'
  }
}

const damaged = () => new CprfError('damaged', 'This recording is cut off or damaged. Copy the file from the server again.')

class Reader {
  private at = 0
  private readonly view: DataView
  private readonly text = new TextDecoder()

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  private take(size: number) {
    const start = this.at
    if (size > this.bytes.length - start) throw damaged()
    this.at += size
    return start
  }

  bool = () => this.bytes[this.take(1)] !== 0
  i32 = () => this.view.getInt32(this.take(4), true)
  u32 = () => this.view.getUint32(this.take(4), true)
  f64 = () => this.view.getFloat64(this.take(8), true)
  u64 = () => {
    const start = this.take(8)
    return this.view.getUint32(start, true) + this.view.getUint32(start + 4, true) * 2 ** 32
  }

  /** Length in 7 bit groups, lowest first, then UTF-8. */
  string() {
    let length = 0
    for (let shift = 0; ; shift += 7) {
      const byte = this.bytes[this.take(1)]
      length += (byte & 0x7f) * 2 ** shift
      if (byte < 0x80) break
      if (shift >= 28) throw damaged()
    }
    const start = this.take(length)
    return this.text.decode(this.bytes.subarray(start, start + length))
  }

  /** `smallest` is the fewest bytes one entry can take, so a broken count fails here and not after a million reads. */
  list<T>(smallest: number, read: () => T): T[] {
    const count = this.i32()
    if (count < 0 || count * smallest > this.bytes.length - this.at) throw damaged()
    return Array.from({ length: count }, read)
  }
}

/** Reads what is inside the gzip layer. */
export function readRecording(bytes: Uint8Array): Recording {
  const reader = new Reader(bytes)
  const { bool, i32, u32, f64, u64 } = reader

  const protocol = i32()
  if (protocol !== PROTOCOL) {
    throw new CprfError(
      'other-version',
      `This recording uses format ${protocol}. This page reads format ${PROTOCOL}, which current Carbon versions write. Update Carbon and record again.`
    )
  }

  const duration = f64()
  if (!Number.isFinite(duration) || duration < 0) throw damaged()
  const isDifference = bool()
  i32()

  // Compared files store sizes of differences, followed by which side was larger. 3 means the second one was.
  const signed = (values: number[]) => {
    const isCompared = bool()
    return values.map((value) => (i32() === 3 && isCompared ? -value : value))
  }

  const assemblies = reader.list(64, (): AssemblyRecord => {
    const values = { time: u64(), share: f64(), exceptions: u64(), calls: u64(), memory: u64() }
    const id = reader.string()
    const names = [reader.string(), reader.string()]
    const kind = KINDS[i32()] ?? 'assembly'
    // A plugin that isn't tracked is only known by its assembly, like Script.Vault.cs.3e4e1ae961c8434084a23a13d9ff0267.
    const untracked = /^Script\.(.+)\.cs\.[0-9a-f]{32}$/.exec(names[0])?.[1]
    const [name, baseName] = untracked ? [untracked, untracked] : names
    const [time, exceptions, calls, memory] = signed([values.time, values.exceptions, values.calls, values.memory])
    return { id, name, baseName, kind, time, calls, memory, exceptions }
  })

  const methods = reader.list(106, (): MethodRecord => {
    const total = u64()
    f64()
    const own = u64()
    f64()
    const rest = [u64(), u64(), u64(), u64(), u64()]
    const name = reader.string()
    const index = i32()
    const [time, ownTime, calls, memory, ownMemory, exceptions, ownExceptions] = signed([total, own, ...rest])
    return { name, assembly: index >= 0 && index < assemblies.length ? index : -1, time, ownTime, calls, memory, ownMemory, exceptions, ownExceptions }
  })

  const types = reader.list(38, (): TypeRecord => {
    const amounts = [u64(), u64()]
    const instanceSize = u32()
    u32()
    const name = reader.string()
    // Left out of the result: Carbon writes 0 for types whose assembly wasn't recorded, the same as for the first one.
    i32()
    const [count, memory] = signed(amounts)
    return { name, count, memory, instanceSize }
  })

  const [count, time] = [u64(), u64()]
  const [gcCount, gcTime] = signed([count, time])

  return { duration, isDifference, assemblies, methods, types, gc: { count: gcCount, time: gcTime } }
}

/** A real recording unpacks to a few MB. More than this is something else. */
const MAX_UNPACKED = 512 * 1024 * 1024

async function gunzip(bytes: Uint8Array<ArrayBuffer>) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_UNPACKED) {
      await reader.cancel()
      throw new CprfError('too-large', 'This file unpacks to more than 512 MB. A recording is never that large.')
    }
    chunks.push(value)
  }

  const all = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.length
  }
  return all
}

/** Reads a .cprf file. Throws a CprfError with a message for the reader when it can't. */
export async function parseCprf(bytes: Uint8Array<ArrayBuffer>): Promise<Recording> {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw new CprfError('not-a-recording', 'This is not a profiler recording. Pick a file that ends in .cprf from the carbon/profiles folder.')
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new CprfError('unsupported-browser', 'This browser can’t unpack recordings. Update it, or use a current Chrome, Firefox, Edge or Safari.')
  }

  let unpacked: Uint8Array
  try {
    unpacked = await gunzip(bytes)
  } catch (error) {
    throw error instanceof CprfError ? error : damaged()
  }
  return readRecording(unpacked)
}
