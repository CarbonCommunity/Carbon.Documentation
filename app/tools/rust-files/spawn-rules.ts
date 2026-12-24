import { type PlacedPrefab, readPlaced, type RuleSource, spotFilter, type SpotFilter } from './world-rules'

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

/** What a server grows by itself: one kind of trees, bushes or wood. */
export interface GrowthRule {
  name: string
  filter: SpotFilter
  cutoff: number
  /** The topologies have to fit this far around it (m). */
  radius: number
  /** How many per square kilometre of ground that suits it. */
  density: number
  cluster: { min: number; max: number; spread: number }
  prefabs: PlacedPrefab[]
  /** There are as many however little ground suits it, instead of fewer. */
  isFixed: boolean
  /** Larger maps don't get more than one of four kilometres. */
  isCapped: boolean
}

const HANDLER = 'assets/prefabs/world/spawn.procmap.v3.prefab'
const ANIMALS: Record<string, string> = { Bear: 'Bears', PolarBear: 'Polar bears', Boar: 'Boars', Chicken: 'Chickens', Cow: 'Cows', Panther: 'Panthers', Rabbit: 'Rabbits', RidableHorse: 'Horses', Sheep: 'Sheep', Snake: 'Snakes', Squirrel: 'Squirrels', Stag: 'Stags', Tiger: 'Tigers', Wolf: 'Wolves' }

const FOLDER = 'assets/bundled/prefabs/autospawn/'
const GROWS = /^resource\/(v3_|swamp-trees|driftwood|logs_)/

/** Everything a server spawns, from the prefab that does it in the game. */
async function* populations({ db, prefabRoot }: RuleSource, withSettings = true): AsyncGenerator<any> {
  const found = await prefabRoot(HANDLER)
  const owner = found && (await db.resolve(found.file, (await found.file.read(found.root)).m_GameObject))
  for (const { component } of owner ? (await owner.file.read(owner.info)).m_Component : []) {
    const script = await db.resolve(owner!.file, component)
    if (!script || (await db.scriptName(script.file, script.info)) !== 'SpawnHandler') continue
    const { SpawnPopulations = [], ConvarSpawnPopulations = [] } = await script.file.read(script.info)
    for (const pointer of [...SpawnPopulations, ...(withSettings ? ConvarSpawnPopulations : [])]) {
      const at = await db.resolve(script.file, pointer)
      const x = at && (await at.file.read(at.info))
      // Some also need water nearby, which can't be told from a place alone.
      if (x?.Filter && !(x.MaxDistanceFromWater > 0)) yield x
    }
  }
}

/** The rules a server spawns by. */
export async function readSpawnRules(source: RuleSource): Promise<SpawnRule[]> {
  const rules: SpawnRule[] = []
  for await (const x of populations(source)) {
    const folder: string = x.ResourceFolder ?? ''
    const animal = ANIMALS[String(x.m_Name).split('.')[0]]
    const group = /^resource\/ore/.test(folder) ? 'ore' : /^resource\/(v3_(?!bushes)|swamp-trees)/.test(folder) ? 'trees' : animal ? 'animals' : null
    if (group) rules.push({ group, name: animal ?? '', filter: spotFilter(x.Filter), cutoff: x.FilterCutoff ?? 0, density: animal ? 1 : x._targetDensity ?? 0 })
  }
  return rules
}

/** The trees, bushes and wood a server grows, with the prefabs it picks from. */
export function readGrowth(source: RuleSource) {
  return readRules(source, (folder) => GROWS.test(folder))
}

/** The ore, barrels, junk piles and all else a server spreads over the land. Animals and vehicles aren't in it: how many there are is up to its settings. */
export function readSpread(source: RuleSource) {
  return readRules(source, (folder) => !GROWS.test(folder))
}

async function readRules(source: RuleSource, isWanted: (folder: string) => boolean): Promise<GrowthRule[]> {
  const rules: GrowthRule[] = []
  const known = new Map<string, Promise<PlacedPrefab | null>>()
  for await (const x of populations(source, false)) {
    const folder: string = x.ResourceFolder ?? ''
    if (!isWanted(folder) || !(x._targetDensity > 0)) continue
    const start = `${FOLDER}${folder.toLowerCase()}/`
    const listed = await Promise.all((x.ResourceList ?? []).map((item: any) => source.prefabOf(item.guid)))
    const paths = folder ? source.paths.filter((path) => path.startsWith(start) && path.endsWith('.prefab')) : listed.filter((path): path is string => !!path)
    const prefabs = await Promise.all(paths.map((path) => {
      let prefab = known.get(path)
      if (!prefab) known.set(path, (prefab = readPlaced(source, path).catch(() => null)))
      return prefab
    }))
    const usable = prefabs.filter((prefab) => !!prefab && prefab.count > 0) as PlacedPrefab[]
    const min = Math.max(1, x.ClusterSizeMin ?? 1)
    const turned = usable.map((prefab) => ({
      ...prefab,
      // Some lie the way the ground does, whatever they say themselves.
      align: prefab.align ?? (x.AlignToNormal ? { normal: 1, gradient: 0 } : null),
      swims: prefab.swims || prefab.path.includes('/junkpile_water/'),
    }))
    if (usable.length) rules.push({ name: String(x.m_Name), filter: spotFilter(x.Filter), cutoff: x.FilterCutoff ?? 0, radius: x.FilterRadius ?? 0, density: x._targetDensity, cluster: { min, max: Math.max(min, x.ClusterSizeMax ?? min), spread: x.ClusterDithering ?? 0 }, prefabs: turned, isFixed: !x.ScaleWithSpawnFilter, isCapped: !x.ScaleWithLargeMaps })
  }
  return rules
}
