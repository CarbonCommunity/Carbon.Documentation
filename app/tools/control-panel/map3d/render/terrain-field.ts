import * as THREE from 'three'
import { SeaMask } from './sea-mask'
import type { MapWorldInfo, SplatType, TerrainMapData, Vec3 } from '../world/map-data'

/** Average sRGB albedo of each terrain layer (Dirt, Snow, Sand, Rock, Grass, Forest, Stones, Gravel), measured from Rust's arrays. */
export const LAYER_AVERAGE_ALBEDO: Vec3[] = [
  [130, 123, 103],
  [206, 208, 208],
  [168, 161, 147],
  [136, 141, 144],
  [138, 125, 103],
  [125, 119, 110],
  [122, 130, 134],
  [142, 147, 142],
]

/** Fallback splat tints (temperate) when the plugin isn't there to send the server's TerrainConfig. */
const DEFAULT_TINTS: Vec3[] = [
  [0.7, 0.685, 0.66],
  [0.874, 0.904, 0.93],
  [0.659, 0.648, 0.606],
  [0.651, 0.614, 0.566],
  [0.478, 0.58, 0.376],
  [0.68, 0.68, 0.545],
  [0.72, 0.683, 0.605],
  [0.64, 0.619, 0.594],
]

export const BIOME_ARID = 1
export const BIOME_TEMPERATE = 2
export const BIOME_TUNDRA = 4
export const BIOME_ARCTIC = 8
export const BIOME_JUNGLE = 16

/** The height the game gives water that isn't there (m). */
export const NO_WATER = -1000
/** Water that is this much above the sea is a river's or a lake's (m). The sea covers what is lower. */
export const FRESH = 0.03

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
const linearToSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)

function dataTexture(data: ArrayBufferView, width: number, height: number, format: THREE.PixelFormat, type: THREE.TextureDataType, linear: boolean) {
  const texture = new THREE.DataTexture(data as any, width, height, format, type)
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  texture.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter
  texture.minFilter = linear ? THREE.LinearFilter : THREE.NearestFilter
  texture.generateMipmaps = false
  texture.unpackAlignment = 1
  texture.flipY = false
  texture.needsUpdate = true
  return texture
}

/** What the graphics card gets of the maps. Large ones take a second to work out, so a worker may have done it already. */
export interface TerrainPictures {
  heights: Float32Array
  normals: Uint8Array
  water: Float32Array
  splats: [Uint8Array, Uint8Array]
  biome: Uint8Array
  macro: Uint8Array
}

/**
 * The server's terrain maps, decoded for both sides: CPU lookups (heights for placing the camera,
 * dominant biome for BiomeVisuals) and the GPU textures the terrain / water / prop shaders sample.
 */
export class TerrainField {
  readonly position: Vec3
  readonly size: Vec3
  readonly oceanLevel: number
  heightRes = 0
  heights: Float32Array | null = null
  waterRes = 0
  water: Float32Array | null = null
  biomeRes = 0
  biomeChannels = 0
  biome: Uint8Array | null = null

  heightTexture: THREE.DataTexture
  normalTexture: THREE.DataTexture
  waterTexture: THREE.DataTexture | null = null
  splatTextures: [THREE.DataTexture, THREE.DataTexture] | null = null
  biomeTexture: THREE.DataTexture | null = null
  alphaTexture: THREE.DataTexture | null = null
  topologyTexture: THREE.DataTexture | null = null
  macroTexture: THREE.DataTexture | null = null

  /** Where the sea is, as land below it can be dry. */
  readonly sea = new SeaMask(this)

  constructor(info: Pick<MapWorldInfo, 'terrainPosition' | 'terrainSize' | 'oceanLevel'>, height: TerrainMapData, private readonly ready: Partial<TerrainPictures> = {}) {
    this.position = info.terrainPosition
    this.size = info.terrainSize
    this.oceanLevel = info.oceanLevel
    this.heightRes = height.res
    this.heights = ready.heights ?? this.decodeShorts(height)
    this.heightTexture = dataTexture(this.heights, height.res, height.res, THREE.RedFormat, THREE.FloatType, false)
    this.normalTexture = this.buildNormals()
  }

  /** Rust stores heights as shorts over the terrain's vertical extent (BitUtility.Short2Float). */
  private decodeShorts(map: TerrainMapData): Float32Array {
    const count = map.res * map.res
    const view = new DataView(map.data.buffer, map.data.byteOffset, map.data.byteLength)
    const out = new Float32Array(count)
    const [, baseY] = this.position
    const sizeY = this.size[1]
    for (let i = 0; i < count; i++) {
      out[i] = baseY + (view.getInt16(i * 2, true) / 32766) * sizeY
    }
    return out
  }

  private buildNormals(): THREE.DataTexture {
    const res = this.heightRes
    const out = this.ready.normals ?? new Uint8Array(res * res * 4)
    if (!this.ready.normals) this.paintNormals(out, 0, 0, res - 1, res - 1)
    return dataTexture(out, res, res, THREE.RGBAFormat, THREE.UnsignedByteType, true)
  }

  /** Works the normals out again for some texels, the last ones included. */
  paintNormals(out: Uint8Array, x0: number, z0: number, x1: number, z1: number) {
    const res = this.heightRes
    const h = this.heights!
    const spacingX = this.size[0] / (res - 1)
    const spacingZ = this.size[2] / (res - 1)
    const last = res - 1
    const scaleX = 0.5 / spacingX
    const scaleZ = 0.5 / spacingZ
    for (let z = z0; z <= z1; z++) {
      const row = z * res
      const down = z > 0 ? res : 0
      const up = z < last ? res : 0
      for (let x = x0, i = row + x0, o = i * 4; x <= x1; x++, i++, o += 4) {
        const nx = (h[x > 0 ? i - 1 : i] - h[x < last ? i + 1 : i]) * scaleX
        const nz = (h[i - down] - h[i + up]) * scaleZ
        const inv = 127.5 / Math.sqrt(nx * nx + 1 + nz * nz)
        out[o] = nx * inv + 127.5
        out[o + 1] = inv + 127.5
        out[o + 2] = nz * inv + 127.5
        out[o + 3] = 255
      }
    }
  }

  setWater(map: TerrainMapData) {
    this.waterRes = map.res
    this.water = this.ready.water ?? this.decodeShorts(map)
    this.waterTexture = dataTexture(this.water, map.res, map.res, THREE.RedFormat, THREE.FloatType, false)
  }

  /** Splat channels → two RGBA textures (layers 0-3, 4-7). */
  setSplat(map: TerrainMapData) {
    const res = map.res
    const count = res * res
    const make = (first: 0 | 4) => {
      const known = this.ready.splats?.[first / 4]
      const out = known ?? new Uint8Array(count * 4)
      for (let c = 0; c < 4 && !known; c++) {
        const channel = first + c
        if (channel >= map.channels) {
          continue
        }
        const src = map.data.subarray(channel * count, (channel + 1) * count)
        for (let i = 0; i < count; i++) {
          out[i * 4 + c] = src[i]
        }
      }
      return dataTexture(out, res, res, THREE.RGBAFormat, THREE.UnsignedByteType, true)
    }
    this.splatTextures = [make(0), make(4)]
    this.splatMap = map
  }

  private splatMap: TerrainMapData | null = null

  setBiome(map: TerrainMapData) {
    this.biomeRes = map.res
    this.biomeChannels = map.channels
    this.biome = map.data
    const count = map.res * map.res
    const known = this.ready.biome
    const out = known ?? new Uint8Array(count * 4)
    for (let c = 0; c < Math.min(4, map.channels) && !known; c++) {
      const src = map.data.subarray(c * count, (c + 1) * count)
      for (let i = 0; i < count; i++) {
        out[i * 4 + c] = src[i]
      }
    }
    this.biomeTexture = dataTexture(out, map.res, map.res, THREE.RGBAFormat, THREE.UnsignedByteType, true)
  }

  setAlpha(map: TerrainMapData) {
    this.alphaTexture = dataTexture(map.data.slice(0, map.res * map.res), map.res, map.res, THREE.RedFormat, THREE.UnsignedByteType, true)
  }

  /** Topology bits, as RGBA bytes of the int (sampled with nearest filtering). */
  setTopology(map: TerrainMapData) {
    const bytes = map.data.slice(0, map.res * map.res * 4)
    this.topologyTexture = dataTexture(bytes, map.res, map.res, THREE.RGBAFormat, THREE.UnsignedByteType, false)
    this.topologyRes = map.res
    this.topology = new Int32Array(bytes.buffer, bytes.byteOffset, map.res * map.res)
  }

  topologyRes = 0
  topology: Int32Array | null = null

  /** TerrainMap.Index: the texel a normalized coordinate falls in. */
  private index(norm: number, res: number) {
    return Math.min(res - 1, Math.max(0, Math.floor(norm * res)))
  }

  /** TerrainTopologyMap.GetTopology(normX, normZ): the bits of the texel at (x, z), 0 without a map. */
  topologyAt(x: number, z: number): number {
    const topology = this.topology
    if (!topology) {
      return 0
    }
    const res = this.topologyRes
    return topology[this.index((z - this.position[2]) / this.size[2], res) * res + this.index((x - this.position[0]) / this.size[0], res)]
  }

  /** TerrainSplatMap.GetSplat(normX, normZ, mask): bilinear, summed over the layers in the mask (0..1). Without a map, 0. */
  splatAt(x: number, z: number, mask: number): number {
    const map = this.splatMap
    if (!map) {
      return 0
    }
    const res = map.res
    const last = res - 1
    const fx = Math.min(1, Math.max(0, (x - this.position[0]) / this.size[0])) * last
    const fz = Math.min(1, Math.max(0, (z - this.position[2]) / this.size[2])) * last
    const x0 = Math.min(last, Math.floor(fx))
    const z0 = Math.min(last, Math.floor(fz))
    const x1 = Math.min(last, x0 + 1)
    const z1 = Math.min(last, z0 + 1)
    const tx = fx - x0
    const tz = fz - z0
    const count = res * res
    const data = map.data
    let sum = 0
    for (let c = 0; c < map.channels; c++) {
      if ((mask & (1 << c)) === 0) {
        continue
      }
      const base = c * count
      const a = data[base + z0 * res + x0] + (data[base + z0 * res + x1] - data[base + z0 * res + x0]) * tx
      const b = data[base + z1 * res + x0] + (data[base + z1 * res + x1] - data[base + z1 * res + x0]) * tx
      sum += a + (b - a) * tz
    }
    return sum / 255
  }

  /**
   * A per-texel terrain colour (splat weights × biome tints × average layer albedo). Shades distant
   * terrain, tints cliff tops and blended rocks, and is the whole look when no bundles are loaded.
   */
  buildMacroColor(splats: SplatType[] | null, painted?: Uint8Array) {
    if (painted) this.ready.macro = painted
    const map = this.splatMap
    if (!map) {
      return
    }
    const res = map.res
    // Per layer, per biome: linear tint × linear average albedo, with the overlay coat as it settles
    // on gently sloped ground (the shader works it out per pixel from the layer's normals).
    const layerColors: number[][][] = []
    for (let layer = 0; layer < 8; layer++) {
      const average = LAYER_AVERAGE_ALBEDO[layer].map((c) => srgbToLinear(c / 255))
      const perBiome: number[][] = []
      for (let b = 0; b < 5; b++) {
        const splat = splats?.[layer]?.biomes[b]
        const tint = splat ? splat.color : [...DEFAULT_TINTS[layer], 1]
        const rgb = [0, 1, 2].map((k) => {
          let c = average[k] * srgbToLinear(tint[k])
          if (splat && splat.overlay[3] > 0 && splat.blendFactor > 0) {
            const coat = splat.overlay[3] * Math.min(1, Math.pow(0.95, Math.max(splat.blendFalloff, 1e-3)) * splat.blendFactor)
            c = c + (srgbToLinear(splat.overlay[k]) - c) * coat
          }
          return linearToSrgb(c)
        })
        perBiome.push(rgb)
      }
      layerColors.push(perBiome)
    }
    this.layerColors = Float32Array.from(layerColors.flat(2))

    const out = this.ready.macro ?? new Uint8Array(res * res * 4)
    if (!this.ready.macro) this.paintMacro(out, 0, 0, res - 1, res - 1)
    this.ready.macro = undefined
    const texture = dataTexture(out, res, res, THREE.RGBAFormat, THREE.UnsignedByteType, true)
    texture.colorSpace = THREE.SRGBColorSpace
    this.macroTexture?.dispose()
    this.macroTexture = texture
  }

  /** Each layer in each biome, as red, green and blue. */
  layerColors = new Float32Array(8 * 5 * 3)

  /** Works the terrain colour out again for some texels, the last ones included. */
  paintMacro(out: Uint8Array, x0: number, z0: number, x1: number, z1: number) {
    const map = this.splatMap!
    const { layerColors, biome, biomeRes } = this
    const { res, data } = map
    const count = res * res
    const layers = Math.min(8, map.channels)
    const biomeCount = biomeRes * biomeRes
    const biomes = Math.min(5, this.biomeChannels)
    const biomeScale = biomeRes / res
    // Of the biomes of the cell before. They rarely change from one to the next.
    const colors = new Float64Array(8 * 3)
    const weights = new Float64Array(5)
    for (let z = z0; z <= z1; z++) {
      const biomeRow = Math.min(biomeRes - 1, Math.floor(z * biomeScale)) * biomeRes
      let isFirst = true
      for (let x = x0; x <= x1; x++) {
        const i = z * res + x
        let isSame = !isFirst
        isFirst = false
        if (biome) {
          const bi = biomeRow + Math.min(biomeRes - 1, Math.floor(x * biomeScale))
          for (let b = 0; b < biomes; b++) {
            const weight = biome[b * biomeCount + bi]
            if (weight === weights[b]) continue
            weights[b] = weight
            isSame = false
          }
        }
        if (!isSame) {
          let total = 0
          for (let b = 0; b < 5; b++) total += weights[b]
          for (let layer = 0; layer < layers; layer++) {
            for (let k = 0; k < 3; k++) {
              let sum = 0
              // Without any biome it's a temperate one.
              if (total === 0) sum = layerColors[(layer * 5 + 1) * 3 + k]
              else for (let b = 0; b < 5; b++) sum += (layerColors[(layer * 5 + b) * 3 + k] * weights[b]) / total
              colors[layer * 3 + k] = sum
            }
          }
        }
        let r = 0
        let g = 0
        let bl = 0
        let wsum = 0
        for (let layer = 0; layer < layers; layer++) {
          const w = data[layer * count + i]
          if (w === 0) continue
          r += colors[layer * 3] * w
          g += colors[layer * 3 + 1] * w
          bl += colors[layer * 3 + 2] * w
          wsum += w
        }
        const o = i * 4
        if (wsum > 0) {
          const scale = 255 / wsum
          out[o] = r * scale
          out[o + 1] = g * scale
          out[o + 2] = bl * scale
        } else {
          out[o] = out[o + 1] = out[o + 2] = 128
        }
        out[o + 3] = 255
      }
    }
  }

  /** World height at (x, z), bilinear, like TerrainHeightMap.GetHeight. */
  heightAt(x: number, z: number): number {
    return this.sample(this.heights!, this.heightRes, x, z)
  }

  /** The ground, or the sea over it. */
  surfaceAt(x: number, z: number): number {
    const ground = this.heightAt(x, z)
    return ground < this.oceanLevel && this.sea.has(x, z) ? this.oceanLevel : ground
  }

  /** How high the water is, whether or not the ground is above it. Far below everything where there is none. */
  waterLevelAt(x: number, z: number): number {
    return this.freshAt(x, z) ?? (this.sea.has(x, z) ? this.oceanLevel : NO_WATER)
  }

  /** How high a river or lake is. The water map has some height far below the ground where there is none, which doesn't count. */
  private freshAt(x: number, z: number) {
    const { water, waterRes: res, position, size } = this
    if (!water) return null
    const nx = Math.min(1, Math.max(0, (x - position[0]) / size[0])) * (res - 1)
    const nz = Math.min(1, Math.max(0, (z - position[2]) / size[2])) * (res - 1)
    const [x0, z0] = [Math.floor(nx), Math.floor(nz)]
    const [fx, fz] = [nx - x0, nz - z0]
    let sum = 0
    let total = 0
    for (let k = 0; k < 4; k++) {
      const height = water[Math.min(res - 1, z0 + (k >> 1)) * res + Math.min(res - 1, x0 + (k & 1))]
      if (height <= this.oceanLevel + FRESH) continue
      const weight = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fz : 1 - fz) + 1e-6
      sum += height * weight
      total += weight
    }
    return total ? sum / total : null
  }

  private sample(data: Float32Array, res: number, x: number, z: number) {
    const nx = Math.min(1, Math.max(0, (x - this.position[0]) / this.size[0])) * (res - 1)
    const nz = Math.min(1, Math.max(0, (z - this.position[2]) / this.size[2])) * (res - 1)
    const x0 = Math.floor(nx)
    const z0 = Math.floor(nz)
    const x1 = Math.min(res - 1, x0 + 1)
    const z1 = Math.min(res - 1, z0 + 1)
    const fx = nx - x0
    const fz = nz - z0
    const a = data[z0 * res + x0] + (data[z0 * res + x1] - data[z0 * res + x0]) * fx
    const b = data[z1 * res + x0] + (data[z1 * res + x1] - data[z1 * res + x0]) * fx
    return a + (b - a) * fz
  }

  /** Biome weights at (x, z) into out (arid, temperate, tundra, arctic, jungle); false before the biome map arrives. */
  biomeWeights(x: number, z: number, out: number[]): boolean {
    const biome = this.biome
    if (!biome) {
      return false
    }
    const res = this.biomeRes
    const ix = Math.min(res - 1, Math.max(0, Math.floor(((x - this.position[0]) / this.size[0]) * res)))
    const iz = Math.min(res - 1, Math.max(0, Math.floor(((z - this.position[2]) / this.size[2]) * res)))
    const i = iz * res + ix
    for (let c = 0; c < out.length; c++) {
      out[c] = c < this.biomeChannels ? biome[c * res * res + i] : 0
    }
    return true
  }

  /** The biome with the largest weight at (x, z), as a TerrainBiome bit: what BiomeVisuals picks. */
  dominantBiome(x: number, z: number): number {
    const biome = this.biome
    if (!biome) {
      return BIOME_TEMPERATE
    }
    const res = this.biomeRes
    const ix = Math.min(res - 1, Math.max(0, Math.floor(((x - this.position[0]) / this.size[0]) * res)))
    const iz = Math.min(res - 1, Math.max(0, Math.floor(((z - this.position[2]) / this.size[2]) * res)))
    const i = iz * res + ix
    let best = 1
    let bestValue = -1
    for (let c = 0; c < this.biomeChannels; c++) {
      const v = biome[c * res * res + i]
      if (v > bestValue) {
        bestValue = v
        best = 1 << c
      }
    }
    return best
  }

  /** All of it, for a page to hand to a field of its own. */
  get pictures(): TerrainPictures {
    const bytes = (texture: THREE.DataTexture | null) => texture!.image.data as unknown as Uint8Array
    return { heights: this.heights!, normals: bytes(this.normalTexture), water: this.water!, splats: [bytes(this.splatTextures![0]), bytes(this.splatTextures![1])], biome: bytes(this.biomeTexture), macro: bytes(this.macroTexture) }
  }

  dispose() {
    for (const t of [this.heightTexture, this.normalTexture, this.waterTexture, this.biomeTexture, this.alphaTexture, this.topologyTexture, this.macroTexture, this.sea.texture, this.sea.dampTexture, ...(this.splatTextures ?? [])]) {
      t?.dispose()
    }
  }
}
