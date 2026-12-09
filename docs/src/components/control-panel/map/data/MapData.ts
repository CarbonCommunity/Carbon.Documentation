import type { Server } from '../../ControlPanel.SaveLoad'
import type { BinaryReader } from '@/utils/BinaryReader'

/** Protocol version of the WebPanelMap plugin this viewer speaks. */
export const PROTOCOL_VERSION = 1
export const PLUGIN_URL = '/plugins/WebPanelMap.cs'

export const enum TerrainMapKind {
  Height = 0,
  Splat = 1,
  Biome = 2,
  Topology = 3,
  Water = 4,
  Alpha = 5,
}

export type Vec3 = [number, number, number]
export type Vec4 = [number, number, number, number]

export interface BiomeSplat {
  color: Vec4
  overlay: Vec4
  smoothness: number
  normalIntensity: number
  blendFactor: number
  blendFalloff: number
}

export interface SplatType {
  name: string
  /** arid, temperate, tundra, arctic, jungle */
  biomes: BiomeSplat[]
  tiling: number
  uvMixMult: number
  uvMixStart: number
  uvMixDist: number
}

export interface TerrainConfigInfo {
  textureBundle: string
  albedoArrays: string[]
  normalArrays: string[]
  splats: SplatType[]
}

export interface Monument {
  label: string
  prefab: string
  position: Vec3
  rotation: Vec4
}

export interface MapTime {
  hour: number
  day: number
  month: number
  year: number
  isDay: boolean
  sunDirection: Vec3
  moonDirection: Vec3
}

export interface MapWorldInfo {
  protocol: number
  worldName: string
  level: string
  procedural: boolean
  custom: boolean
  size: number
  seed: number
  terrainPosition: Vec3
  terrainSize: Vec3
  oceanLevel: number
  resolutions: { height: number; splat: number; biome: number; topology: number; water: number; alpha: number }
  config: TerrainConfigInfo | null
  monuments: Monument[]
  time: MapTime | null
}

export interface TerrainMapData {
  kind: TerrainMapKind
  res: number
  channels: number
  bytesPerElement: number
  /** Raw little-endian elements, [channel][z][x]. */
  data: Uint8Array
}

/** Placed prefabs / resources, in flat arrays (a large map has hundreds of thousands). */
export interface PrefabSet {
  paths: string[]
  count: number
  pathIndex: Int32Array
  positions: Float32Array
  /** Quaternions (x, y, z, w) — Euler rotations from WorldData are converted on read. */
  rotations: Float32Array
  scales: Float32Array
  categories: string[] | null
}

export const enum PathKind {
  Road = 0,
  Rail = 1,
}

/** A road or rail (PathList): its spline and the settings its mesh is generated with. */
export interface MapPath {
  name: string
  kind: PathKind
  /** Roads: 0 ring road, 1 road, 2 trail (no mesh). */
  hierarchy: number
  width: number
  randomScale: number
  meshOffset: number
  terrainOffset: number
  spline: boolean
  circular: boolean
  start: boolean
  end: boolean
  minIndex: number
  maxIndex: number
  length: number
  points: Float32Array
  tangents: Float32Array
  /** PathList.GetRadius sampled every radiusStep metres along the path. */
  radiusStep: number
  radii: Float32Array
}

export class PluginMissingError extends Error {
  constructor() {
    super('The WebPanelMap plugin did not answer.')
  }
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

class BlobReader {
  private offset = 0
  private readonly view: DataView
  private static readonly decoder = new TextDecoder()
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  i32() {
    const v = this.view.getInt32(this.offset, true)
    this.offset += 4
    return v
  }
  f32() {
    const v = this.view.getFloat32(this.offset, true)
    this.offset += 4
    return v
  }
  u8() {
    return this.bytes[this.offset++]
  }
  f32s(count: number) {
    const out = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      out[i] = this.f32()
    }
    return out
  }
  str() {
    const length = this.i32()
    const s = BlobReader.decoder.decode(this.bytes.subarray(this.offset, this.offset + length))
    this.offset += length
    return s
  }
}

const DEG = Math.PI / 180

/** Unity's Quaternion.Euler (ZXY order: z first, then x, then y). */
function eulerToQuaternion(x: number, y: number, z: number, out: Float32Array, o: number) {
  const cx = Math.cos(x * DEG * 0.5)
  const sx = Math.sin(x * DEG * 0.5)
  const cy = Math.cos(y * DEG * 0.5)
  const sy = Math.sin(y * DEG * 0.5)
  const cz = Math.cos(z * DEG * 0.5)
  const sz = Math.sin(z * DEG * 0.5)
  out[o] = sx * cy * cz + cx * sy * sz
  out[o + 1] = cx * sy * cz - sx * cy * sz
  out[o + 2] = cx * cy * sz - sx * sy * cz
  out[o + 3] = cx * cy * cz + sx * sy * sz
}

function readVec3(read: BinaryReader): Vec3 {
  return [read.float(), read.float(), read.float()]
}

function readVec4(read: BinaryReader): Vec4 {
  return [read.float(), read.float(), read.float(), read.float()]
}

function readTime(read: BinaryReader): MapTime | null {
  if (!read.bool()) {
    return null
  }
  return {
    hour: read.float(),
    day: read.int32(),
    month: read.int32(),
    year: read.int32(),
    isDay: read.bool(),
    sunDirection: readVec3(read),
    moonDirection: readVec3(read),
  }
}

/** The WebPanelMap plugin's RPCs, over the selected server's bridge connection. */
export class MapDataClient {
  private readonly terrainWaiters = new Map<TerrainMapKind, ((map: TerrainMapData | null) => void)[]>()
  private disposed = false

  constructor(private readonly server: Server) {}

  private call<T>(rpc: string, parse: (read: BinaryReader) => T | Promise<T>, timeoutMs: number, ...args: unknown[]): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new PluginMissingError()), timeoutMs)
      this.server.setRpc(rpc, (read: unknown) => {
        clearTimeout(timer)
        if (this.disposed) {
          return
        }
        Promise.resolve()
          .then(() => parse(read as BinaryReader))
          .then(resolve, reject)
      })
      this.server.sendCall(rpc, ...args)
    })
  }

  worldInfo(): Promise<MapWorldInfo> {
    return this.call(
      'MapWorldInfo',
      (read) => {
        const info: MapWorldInfo = {
          protocol: read.int32(),
          worldName: read.string(),
          level: read.string(),
          procedural: read.bool(),
          custom: read.bool(),
          size: read.uint32(),
          seed: read.uint32(),
          terrainPosition: readVec3(read),
          terrainSize: readVec3(read),
          oceanLevel: read.float(),
          resolutions: { height: read.int32(), splat: read.int32(), biome: read.int32(), topology: read.int32(), water: read.int32(), alpha: read.int32() },
          config: null,
          monuments: [],
          time: null,
        }
        if (read.bool()) {
          const refs = () => Array.from({ length: read.int32() }, () => read.string())
          const config: TerrainConfigInfo = { textureBundle: read.string(), albedoArrays: refs(), normalArrays: refs(), splats: [] }
          const splatCount = read.int32()
          for (let i = 0; i < splatCount; i++) {
            const name = read.string()
            const biomes: BiomeSplat[] = []
            for (let b = 0; b < 5; b++) {
              biomes.push({ color: readVec4(read), overlay: readVec4(read), smoothness: read.float(), normalIntensity: read.float(), blendFactor: read.float(), blendFalloff: read.float() })
            }
            config.splats.push({ name, biomes, tiling: read.float(), uvMixMult: read.float(), uvMixStart: read.float(), uvMixDist: read.float() })
          }
          info.config = config
        }
        const monumentCount = read.int32()
        for (let i = 0; i < monumentCount; i++) {
          info.monuments.push({ label: read.string(), prefab: read.string(), position: readVec3(read), rotation: readVec4(read) })
        }
        info.time = readTime(read)
        return info
      },
      8000
    )
  }

  time(): Promise<MapTime | null> {
    return this.call('MapTime', readTime, 8000)
  }

  /** Terrain maps are requested together; one handler routes each response by its kind. */
  terrainMap(kind: TerrainMapKind): Promise<TerrainMapData | null> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new PluginMissingError()), 120000)
      const waiters = this.terrainWaiters.get(kind) ?? []
      waiters.push((map) => {
        clearTimeout(timer)
        resolve(map)
      })
      this.terrainWaiters.set(kind, waiters)
      this.server.setRpc('MapTerrainData', (read: unknown) => this.onTerrainMap(read as BinaryReader))
      this.server.sendCall('MapTerrainData', kind)
    })
  }

  private async onTerrainMap(read: BinaryReader) {
    if (this.disposed) {
      return
    }
    const kind = read.int32() as TerrainMapKind
    const res = read.int32()
    const channels = read.int32()
    const bytesPerElement = read.int32()
    read.int32() // raw length
    const length = read.int32()
    const compressed = length > 0 ? read.bytes(length) : null
    const data = compressed ? await gunzip(compressed) : null
    const waiters = this.terrainWaiters.get(kind) ?? []
    this.terrainWaiters.delete(kind)
    const map = data ? { kind, res, channels, bytesPerElement, data } : null
    for (const waiter of waiters) {
      waiter(map)
    }
  }

  prefabs(): Promise<PrefabSet> {
    return this.call('MapPrefabs', (read) => this.readPrefabBlob(read, true), 60000)
  }

  resources(): Promise<PrefabSet> {
    return this.call('MapResources', (read) => this.readPrefabBlob(read, false), 60000)
  }

  /** Roads and rails. Older plugins don't have the RPC: that times out to an empty list. */
  paths(): Promise<MapPath[]> {
    return this.call(
      'MapPaths',
      async (read) => {
        const length = read.int32()
        if (length <= 0) {
          return []
        }
        const blob = new BlobReader(await gunzip(read.bytes(length)))
        const count = blob.i32()
        const out: MapPath[] = []
        for (let i = 0; i < count; i++) {
          const name = blob.str()
          const kind = blob.i32() as PathKind
          const hierarchy = blob.i32()
          const width = blob.f32()
          const randomScale = blob.f32()
          const meshOffset = blob.f32()
          const terrainOffset = blob.f32()
          const flags = blob.u8()
          const minIndex = blob.i32()
          const maxIndex = blob.i32()
          const pathLength = blob.f32()
          const pointCount = blob.i32()
          const points = blob.f32s(pointCount * 3)
          const tangents = blob.f32s(pointCount * 3)
          const radiusStep = blob.f32()
          const radii = blob.f32s(blob.i32())
          out.push({
            name,
            kind,
            hierarchy,
            width,
            randomScale,
            meshOffset,
            terrainOffset,
            spline: (flags & 1) !== 0,
            circular: (flags & 2) !== 0,
            start: (flags & 4) !== 0,
            end: (flags & 8) !== 0,
            minIndex,
            maxIndex,
            length: pathLength,
            points,
            tangents,
            radiusStep,
            radii,
          })
        }
        return out
      },
      30000
    ).catch(() => [])
  }

  private async readPrefabBlob(read: BinaryReader, worldData: boolean): Promise<PrefabSet> {
    const length = read.int32()
    const blob = new BlobReader(await gunzip(read.bytes(length)))
    const paths = Array.from({ length: blob.i32() }, () => blob.str())
    const count = blob.i32()
    const set: PrefabSet = {
      paths,
      count,
      pathIndex: new Int32Array(count),
      positions: new Float32Array(count * 3),
      rotations: new Float32Array(count * 4),
      scales: new Float32Array(count * 3),
      categories: worldData ? new Array<string>(count) : null,
    }
    for (let i = 0; i < count; i++) {
      set.pathIndex[i] = blob.i32()
      if (set.categories) {
        set.categories[i] = blob.str()
      }
      set.positions[i * 3] = blob.f32()
      set.positions[i * 3 + 1] = blob.f32()
      set.positions[i * 3 + 2] = blob.f32()
      if (worldData) {
        eulerToQuaternion(blob.f32(), blob.f32(), blob.f32(), set.rotations, i * 4)
      } else {
        for (let k = 0; k < 4; k++) {
          set.rotations[i * 4 + k] = blob.f32()
        }
      }
      set.scales[i * 3] = blob.f32()
      set.scales[i * 3 + 1] = blob.f32()
      set.scales[i * 3 + 2] = blob.f32()
    }
    return set
  }

  /**
   * Carbon's built-in terrain RPC, for servers without the plugin: heights only, no splat / biome /
   * water maps. Returned as a world info + height map pair so the rest of the viewer is unchanged.
   */
  legacyTerrain(): Promise<{ info: MapWorldInfo; height: TerrainMapData }> {
    return this.call(
      'LoadTerrain',
      (read) => {
        const res = read.int32()
        const worldSize = read.int32()
        const positionY = read.float()
        const sizeY = read.float()
        const data = read.bytes(read.int32()).slice()
        const info: MapWorldInfo = {
          protocol: 0,
          worldName: '',
          level: '',
          procedural: true,
          custom: false,
          size: worldSize,
          seed: 0,
          terrainPosition: [-worldSize / 2, positionY, -worldSize / 2],
          terrainSize: [worldSize, sizeY, worldSize],
          oceanLevel: 0,
          resolutions: { height: res, splat: 0, biome: 0, topology: 0, water: 0, alpha: 0 },
          config: null,
          monuments: [],
          time: null,
        }
        return { info, height: { kind: TerrainMapKind.Height, res, channels: 1, bytesPerElement: 2, data } }
      },
      30000
    )
  }

  /** Carbon's built-in prefab list (WorldData), for servers without the plugin. */
  legacyPrefabs(): Promise<PrefabSet> {
    return this.call(
      'LoadMap',
      (read) => {
        const count = read.int32()
        const paths: string[] = []
        const pathIndices = new Map<string, number>()
        const set: PrefabSet = {
          paths,
          count,
          pathIndex: new Int32Array(count),
          positions: new Float32Array(count * 3),
          rotations: new Float32Array(count * 4),
          scales: new Float32Array(count * 3),
          categories: new Array<string>(count),
        }
        for (let i = 0; i < count; i++) {
          set.categories![i] = read.string()
          read.uint32() // prefab id
          const path = read.string()
          let index = pathIndices.get(path)
          if (index === undefined) {
            index = paths.length
            paths.push(path)
            pathIndices.set(path, index)
          }
          set.pathIndex[i] = index
          set.positions.set(readVec3(read), i * 3)
          const [rx, ry, rz] = readVec3(read)
          eulerToQuaternion(rx, ry, rz, set.rotations, i * 4)
          set.scales.set(readVec3(read), i * 3)
        }
        return set
      },
      60000
    )
  }

  dispose() {
    this.disposed = true
    this.terrainWaiters.clear()
  }
}
