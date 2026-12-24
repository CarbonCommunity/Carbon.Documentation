import { type RuleSource, spotFilter, type SpotFilter } from './world-rules'

/** Where the game lets one kind of thing come up by itself. */
export interface SpawnRule {
  group: 'trees' | 'ore' | 'animals'
  /** Its own name for animals. */
  name: string
  filter: SpotFilter
  /** Places that suit it less than this get none, 0 to 1. */
  cutoff: number
  /** How many per square kilometre the game goes for, or 1 where the server's settings say. */
  density: number
}

const HANDLER = 'assets/prefabs/world/spawn.procmap.v3.prefab'
const ANIMALS: Record<string, string> = { Bear: 'Bears', PolarBear: 'Polar bears', Boar: 'Boars', Chicken: 'Chickens', Cow: 'Cows', Panther: 'Panthers', Rabbit: 'Rabbits', RidableHorse: 'Horses', Sheep: 'Sheep', Snake: 'Snakes', Squirrel: 'Squirrels', Stag: 'Stags', Tiger: 'Tigers', Wolf: 'Wolves' }

/** The rules a server spawns by, from the prefab that does it in the game. */
export async function readSpawnRules({ db, prefabRoot }: RuleSource): Promise<SpawnRule[]> {
  const found = await prefabRoot(HANDLER)
  const owner = found && (await db.resolve(found.file, (await found.file.read(found.root)).m_GameObject))
  const rules: SpawnRule[] = []
  for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
    const script = await db.resolve(owner!.file, component)
    if (!script || (await db.scriptName(script.file, script.info)) !== 'SpawnHandler') continue
    const { SpawnPopulations = [], ConvarSpawnPopulations = [] } = await script.file.read(script.info)
    for (const pointer of [...SpawnPopulations, ...ConvarSpawnPopulations]) {
      const at = await db.resolve(script.file, pointer)
      const x = at && (await at.file.read(at.info))
      // Some also need water nearby, which can't be told from a place alone.
      if (!x?.Filter || x.MaxDistanceFromWater > 0) continue
      const folder: string = x.ResourceFolder ?? ''
      const animal = ANIMALS[String(x.m_Name).split('.')[0]]
      const group = /^resource\/ore/.test(folder) ? 'ore' : /^resource\/(v3_(?!bushes)|swamp-trees)/.test(folder) ? 'trees' : animal ? 'animals' : null
      if (group) rules.push({ group, name: animal ?? '', filter: spotFilter(x.Filter), cutoff: x.FilterCutoff ?? 0, density: animal ? 1 : x._targetDensity ?? 0 })
    }
  }
  return rules
}
