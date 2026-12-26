import { BIOMES, GROUNDS, type Layer, TOPOLOGIES } from '../model/layers'

/** The settings of the game's rules in words. */
export interface FieldInfo {
  path: string
  name: string
  about?: string
  kind: 'number' | 'switch' | 'choice' | 'layers'
  unit?: string
  min?: number
  step?: number
  choices?: string[]
  layers?: Layer[]
  /** What the number is when all of the layers count. */
  isAllByDefault?: boolean
  /** The editor's own generator goes without it. */
  isRustOnly?: boolean
}

type Known = Omit<FieldInfo, 'path' | 'kind'> & { kind?: FieldInfo['kind'] }

const DISTANCES = ['Doesn’t matter', 'As near as can be', 'As far as can be']
const KNOWN: Record<string, Known> = {
  TargetCount: { name: 'How many at most', about: '0 is as many as there is room for.', min: 0 },
  MinWorldSize: { name: 'Only on maps from', unit: 'm', min: 0, step: 250 },
  MinDistanceSameType: { name: 'Apart from each other', unit: 'm', min: 0, step: 50 },
  MinDistanceDifferentType: { name: 'Apart from other monuments', unit: 'm', min: 0, step: 50 },
  DistanceSameType: { name: 'Room between each other', kind: 'choice', choices: DISTANCES, isRustOnly: true },
  DistanceDifferentType: { name: 'Room to other monuments', kind: 'choice', choices: DISTANCES, isRustOnly: true },
  SkipLandlockedOcean: { name: 'Not at water that is cut off from the sea', kind: 'switch', isRustOnly: true },
  NexusOnly: { name: 'Only with Nexus', kind: 'switch', isRustOnly: true },
  BlendTopologyNot: { name: 'Its land doesn’t touch', kind: 'layers', layers: TOPOLOGIES },
  RoadType: { name: 'Which roads', kind: 'choice', choices: ['Side roads and the ring', 'Side roads', 'The ring', 'Side roads and trails', 'Trails'], isRustOnly: true },
  MinDistanceFromTerrain: { name: 'From the coast, at least', unit: 'm', min: 0, step: 50 },
  MaxDistanceFromTerrain: { name: 'From the coast, at most', unit: 'm', min: 0, step: 50 },
  DistanceBetweenMonuments: { name: 'Apart from each other', unit: 'm', min: 0, step: 50 },
  ObjectDistance: { name: 'One every', about: 'Smaller puts more of them on the map.', unit: 'm', min: 0.5, step: 1 },
  ObjectDithering: { name: 'Moved at random by up to', unit: 'm', min: 0 },
  ObjectDensity: { name: 'Tries per km²', about: 'More puts more of them on the map.', min: 0, step: 100 },
  RetryMultiplier: { name: 'Tries', min: 1, step: 10 },
  CutoffSlopeInitial: { name: 'Begins where the land is steeper than', unit: '°', min: 0 },
  CutoffSlopeRepeat: { name: 'Goes on where the land is steeper than', unit: '°', min: 0 },
  MinTerrainHeight: { name: 'Land at least this high', unit: 'm' },
  MaxTerrainHeight: { name: 'Land at most this high', unit: 'm' },
  MinCliffHeight: { name: 'Cliffs at least this high', unit: 'm', isRustOnly: true },
  MaxCliffHeight: { name: 'Cliffs at most this high', unit: 'm', isRustOnly: true },
  MinCliffScale: { name: 'Smallest scale', min: 0.1, step: 0.05, isRustOnly: true },
  MaxCliffScale: { name: 'Largest scale', min: 0.1, step: 0.05, isRustOnly: true },
  TargetLength: { name: 'Cliffs in a row', about: '0 is as many as fit.', min: 0, isRustOnly: true },
  Density: { name: 'How likely', about: 'From 0 to 1.', min: 0, step: 0.05 },
  Distance: { name: 'One every', unit: 'm', min: 1 },
  Dithering: { name: 'Moved at random by up to', unit: 'm', min: 0, isRustOnly: true },
  Offset: { name: 'Away from the edge', unit: 'm' },
  AlignToNormal: { name: 'Leans with the land', kind: 'switch', isRustOnly: true },
  MaxSlope: { name: 'Steepest land', unit: '°', min: 0, isRustOnly: true },
  SplatType: { name: 'Ground', kind: 'layers', layers: GROUNDS, isAllByDefault: true },
  BiomeType: { name: 'Biomes', kind: 'layers', layers: BIOMES, isAllByDefault: true },
  TopologyAny: { name: 'On any of', kind: 'layers', layers: TOPOLOGIES, isAllByDefault: true },
  TopologyAll: { name: 'Only where there is', kind: 'layers', layers: TOPOLOGIES },
  TopologyNot: { name: 'Not on', kind: 'layers', layers: TOPOLOGIES },
}
/** What only the game's own code makes sense of. */
const HIDDEN = /(^|\.)(Mode|AnchorMode\w*|FilterMode\w*|Placement|HeightToTerrain|Alignment|Side|PreventBuildingPadding)$/
/** Rules whose parts the editor has its own way for. */
const RUST_RULES = /^(PlaceWaterTreatmentPipes|PlaceJungleVines|PlaceMonumentsRailside|GenerateRailRing)$/

const GROUPS: Record<string, string> = { Start: 'At the start', End: 'At the end', Side: 'Along the side', Path: 'On the way' }

export interface FieldGroup {
  name: string
  fields: FieldInfo[]
}

/** The settings of a rule that somebody can change, and where they belong. */
export function fieldsOf(rule: { script: string; data: any }): FieldGroup[] {
  const groups = new Map<string, FieldInfo[]>()
  const isRust = RUST_RULES.test(rule.script)
  function collect(on: any, at: string, group: string, depth: number) {
    if (!on || typeof on !== 'object' || depth > 4) return
    for (const [key, value] of Object.entries<any>(on)) {
      const path = at + key
      // What Unity keeps for itself, and links to other files.
      if (key.startsWith('m_') || key === 'guid') continue
      if (Array.isArray(value)) value.forEach((x, i) => collect(x, `${path}.${i}.`, value.length > 1 ? `${GROUPS[key] ?? key} ${i + 1}` : GROUPS[key] ?? key, depth + 1))
      else if (value && typeof value === 'object') collect(value, `${path}.`, key === 'Filter' || key === 'Cluster' ? group : GROUPS[key] ?? key, depth + 1)
      else if (KNOWN[key] && !HIDDEN.test(path) && (typeof value === 'number' || typeof value === 'boolean')) {
        const { kind = 'number', ...info } = KNOWN[key]
        const list = groups.get(group) ?? groups.set(group, []).get(group)!
        list.push({ path, kind, ...info, isRustOnly: isRust || info.isRustOnly })
      }
    }
  }
  collect(rule.data, '', '', 0)
  // Numbers first, places after them.
  return [...groups].map(([name, fields]) => ({ name, fields: [...fields.filter((x) => x.kind !== 'layers'), ...fields.filter((x) => x.kind === 'layers')] }))
}

export const RULE_GROUPS: [name: string, has: (script: string) => boolean][] = [
  ['Monuments', (x) => x.startsWith('PlaceMonuments')],
  ['Roads, rails, rivers and power', (x) => /^(Generate|PlaceRoad|PlaceRiver|PlacePower|PlaceWater)/.test(x)],
  ['Cliffs', (x) => x.startsWith('PlaceCliffs')],
  ['Rocks and decoration', () => true],
]
