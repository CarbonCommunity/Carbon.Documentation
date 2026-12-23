/**
 * Only a Rust server's own files can make the map it gets from a size and a seed. The page can't run them, so it
 * says what to run, and looks into the server's folder for the map that comes out.
 */
export interface WantedMap {
  size: number
  seed: number
}

/** The generator that newer servers come with, or the server itself. */
export type Maker = { kind: 'generator'; path: string } | { kind: 'server'; path: string }

export const canPickFolder = typeof window !== 'undefined' && 'showDirectoryPicker' in window
/** For browsers that can't open folders. */
export const MAKERS: Record<Maker['kind'], Maker> = {
  generator: { kind: 'generator', path: 'bin\\win-x64\\ferrite-mapgen.exe' },
  server: { kind: 'server', path: '.\\RustDedicated.exe' },
}
/** Where a server that only makes a map keeps its files, so it stays away from the real ones. */
const IDENTITY = 'mapeditor'

export function commandFor({ kind, path }: Maker, { size, seed }: WantedMap) {
  if (kind === 'generator') return `${path} --seed ${seed} --size ${size} --pack data/content/server.fpack --store data/content/store`
  return `${path} -batchmode -nographics +server.identity ${IDENTITY} +server.port 28915 +server.queryport 28916 +rcon.port 28917 +server.level "Procedural Map" +server.seed ${seed} +server.worldsize ${size}`
}

type Folder = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }

async function inside(folder: Folder, ...names: string[]) {
  let at = folder
  for (const name of names) at = (await at.getDirectoryHandle(name)) as Folder
  return at
}

async function makerIn(folder: Folder): Promise<Maker | null> {
  const bin = await inside(folder, 'bin').catch(() => null)
  if (bin) {
    for await (const [system, entry] of bin.entries()) {
      if (entry.kind !== 'directory') continue
      for await (const [name] of (entry as Folder).entries()) {
        if (/^ferrite-mapgen(\.exe)?$/i.test(name)) return { kind: 'generator', path: ['bin', system, name].join(name.endsWith('.exe') ? '\\' : '/') }
      }
    }
  }
  for await (const [name] of folder.entries()) {
    if (/^RustDedicated\.exe$/i.test(name)) return { kind: 'server', path: `.\\${name}` }
    if (name === 'RustDedicated') return { kind: 'server', path: `./${name}` }
  }
  return null
}

export class ServerFolder {
  private constructor(
    private readonly folder: Folder,
    readonly maker: Maker
  ) {}

  static async pick() {
    const folder = (await (window as unknown as { showDirectoryPicker(options: object): Promise<Folder> }).showDirectoryPicker({ id: 'rust-server', mode: 'read' })) as Folder
    const maker = await makerIn(folder)
    if (!maker) throw new Error(`“${folder.name}” isn’t a Rust server’s folder. Choose the one that has RustDedicated in it.`)
    return new ServerFolder(folder, maker)
  }

  get name() {
    return this.folder.name
  }

  /** The newest map of this size and seed, from the generator or from any server that ran here. */
  async find({ size, seed }: WantedMap): Promise<File | null> {
    const places = [this.folder]
    const server = await inside(this.folder, 'server').catch(() => null)
    if (server) for await (const [, entry] of server.entries()) if (entry.kind === 'directory') places.push(entry as Folder)
    const name = new RegExp(`^proceduralmap\\.${size}\\.${seed}\\.\\d+\\.map$`, 'i')
    let newest: File | null = null
    for (const place of places) {
      for await (const [file, entry] of place.entries()) {
        if (entry.kind !== 'file' || !name.test(file)) continue
        const found = await (entry as FileSystemFileHandle).getFile()
        if (found.size && found.lastModified > (newest?.lastModified ?? 0)) newest = found
      }
    }
    return newest
  }
}
