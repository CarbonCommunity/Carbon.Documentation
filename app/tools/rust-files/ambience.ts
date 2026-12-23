import type { AssetFile, AssetObject, AssetSource } from './asset-source'
import { type EffectSound, readDefinition } from './effect'

type Range = [least: number, most: number]

/** Something to hear where all of this fits. */
export interface AmbientSound {
  name: string
  /** One of these, by chance. None is silence. */
  sounds: EffectSound[]
  /** Seconds between two of them, for what isn't a loop. */
  pause: Range
  /** Bits of TerrainBiome and TerrainTopology. */
  biomes: number
  topologies: number
  /** Bits of the environment volumes it is heard in, 0 for outside. */
  environment: number
  /** How well it fits at an hour of the day. Below 0 it isn't heard. */
  time: [hour: number, value: number][]
  rain: Range
  wind: Range
  snow: Range
  waves: Range
}

/** A layer of the sounds around a player: one loop at a time, and calls now and then. */
export interface AmbientLayer {
  name: string
  /** Seconds one loop takes to give way to the next. */
  fade: number
  isUnderWater: boolean
  isAboveWater: boolean
  loops: AmbientSound[]
  calls: AmbientSound[]
}

const EMITTERS = ['baseambienceemitter', 'lifeambienceemitter', 'ocean/oceanambienceemitter', 'rainambienceemitter', 'underwaterambienceemitter']
const FOLDER = 'assets/content/sound/ambience/'

const range = (value: any): Range => [Number(value?.min ?? 0), Number(value?.max ?? 1)]

/** What follows a player around and sounds like the place they are in. */
export async function readAmbience(db: AssetSource, prefabRoot: (path: string) => Promise<{ file: AssetFile; root: AssetObject } | null>): Promise<AmbientLayer[]> {
  const layers: AmbientLayer[] = []
  for (const name of EMITTERS) {
    const found = await prefabRoot(`${FOLDER}${name}.prefab`).catch(() => null)
    if (!found) {
      continue
    }
    const transform = await found.file.read(found.root)
    const owner = await db.resolve(found.file, transform.m_GameObject)
    for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
      const script = await db.resolve(owner!.file, component)
      if (!script || !(await db.scriptName(script.file, script.info).catch(() => '')).endsWith('AmbienceEmitter')) {
        continue
      }
      const data = await script.file.read(script.info)
      layers.push({
        name,
        fade: Number(data.crossfadeTime) || 5,
        isUnderWater: !!Number(data.playUnderwater),
        isAboveWater: !!Number(data.playAbovewater),
        loops: await readList(db, script.file, data.baseAmbience),
        calls: await readList(db, script.file, data.stings),
      })
    }
  }
  return layers
}

async function readList(db: AssetSource, file: AssetFile, pointer: any): Promise<AmbientSound[]> {
  const list = pointer ? await db.resolve(file, pointer) : null
  if (!list) {
    return []
  }
  const out: AmbientSound[] = []
  for (const each of (await list.file.read(list.info)).defs ?? []) {
    const found = await db.resolve(list.file, each)
    if (!found) {
      continue
    }
    const data = await found.file.read(found.info)
    const sounds: EffectSound[] = []
    for (const sound of data.sounds ?? []) {
      const definition = await db.resolve(found.file, sound)
      const read = definition && (await readDefinition(db, definition))
      if (read) {
        sounds.push(read)
      }
    }
    out.push({
      name: data.m_Name ?? '',
      sounds,
      pause: range(data.stingFrequency),
      biomes: Number(data.biomes ?? -1),
      topologies: Number(data.topologies ?? -1),
      environment: Number(data.useEnvironmentType) ? Number(data.environmentType) : 0,
      time: (data.time?.m_Curve ?? []).map((x: any) => [x.time, x.value]),
      rain: range(data.rain),
      wind: range(data.wind),
      snow: range(data.snow),
      waves: range(data.waves),
    })
  }
  return out
}
