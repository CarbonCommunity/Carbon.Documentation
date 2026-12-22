import type { AssemblyKind, AssemblyRecord, MethodRecord, Recording, TypeRecord } from './cprf'

/** The method, calls per second, microseconds per call, bytes per call */
type Method = [name: string, calls: number, time: number, memory: number]

interface Source {
  name: string
  kind: AssemblyKind
  methods: Method[]
}

const SECONDS = 60

const slowRaids: Method[] = [
  ['FindTargets (UnityEngine.Vector3,single)', 30, 610, 48_200],
  ['OnTick ()', 30, 36, 320],
  ['OnEntityDeath (BaseCombatEntity,HitInfo)', 4.2, 88, 1_900],
  ['SpawnWave (int)', 0.1, 5_400, 220_000],
]
const fixedRaids: Method[] = [
  ['FindTargets (UnityEngine.Vector3,single)', 2, 540, 9_400],
  ['OnTick ()', 30, 4, 0],
  ...slowRaids.slice(2),
]

const sources = (raids: Method[]): Source[] => [
  { name: 'DemoRaids', kind: 'plugin', methods: raids },
  {
    name: 'DemoHud',
    kind: 'plugin',
    methods: [
      ['RefreshAll ()', 2, 1_350, 96_000],
      ['BuildPanel (BasePlayer)', 80, 31, 7_400],
      ['OnPlayerConnected (BasePlayer)', 0.05, 420, 12_000],
    ],
  },
  {
    name: 'DemoStats',
    kind: 'plugin',
    methods: [
      ['Save ()', 0.0167, 38_000, 3_400_000],
      ['OnDispenserGather (ResourceDispenser,BasePlayer,Item)', 22, 11, 180],
      ['OnEntityTakeDamage (BaseCombatEntity,HitInfo)', 145, 3.1, 64],
    ],
  },
  {
    name: 'DemoZones',
    kind: 'plugin',
    methods: [
      ['OnEntityEnter (TriggerBase,BaseEntity)', 38, 14, 220],
      ['IsInside (BasePlayer,string)', 410, 0.9, 0],
    ],
  },
  { name: 'DemoShop', kind: 'plugin', methods: [['OpenPage (BasePlayer,int)', 0.6, 480, 84_000], ['CanUseVending (BasePlayer,VendingMachine)', 1.4, 7, 96]] },
  { name: 'DemoKits', kind: 'plugin', methods: [['CmdKit (BasePlayer,string,string[])', 0.3, 260, 31_000], ['OnPlayerRespawned (BasePlayer)', 0.2, 95, 2_600]] },
  { name: 'DemoVotes', kind: 'plugin', methods: [['CheckVotes ()', 0.1, 120, 5_800]] },
  { name: 'GatherManagerModule', kind: 'module', methods: [['OnCollectiblePickup (CollectibleEntity,BasePlayer)', 3, 9, 40]] },
]

const TYPES: [name: string, perSecond: number, size: number][] = [
  ['System.Collections.Generic.List<BaseEntity>', 31, 46_300],
  ['System.String', 5_200, 118],
  ['BaseEntity[]', 62, 1_900],
  ['System.Text.StringBuilder', 96, 640],
  ['Oxide.Game.Rust.Cui.CuiElement', 640, 88],
  ['Newtonsoft.Json.Linq.JProperty', 380, 112],
  ['UnityEngine.Collider[]', 30, 1_050],
  ['System.Object[]', 900, 32],
]

/** Made-up numbers, so people can look around before they have a recording. The second one has the slow plugin fixed. */
export function sampleRecording(isFixed = false): Recording {
  const assemblies: AssemblyRecord[] = []
  const methods: MethodRecord[] = []

  for (const source of sources(isFixed ? fixedRaids : slowRaids)) {
    const own = source.methods.map(([name, perSecond, time, memory]): MethodRecord => {
      const calls = Math.round(perSecond * SECONDS)
      const ownTime = Math.round(calls * time)
      return {
        name: `${source.kind === 'plugin' ? 'Carbon.Plugins' : 'Carbon.Modules'}.${source.name}:${name}`,
        assembly: assemblies.length,
        time: ownTime,
        ownTime,
        calls,
        memory: calls * memory,
        ownMemory: calls * memory,
        exceptions: 0,
        ownExceptions: 0,
      }
    })
    if (source.name === 'DemoRaids' || source.name === 'DemoHud') {
      // In these two one method calls the other: OnTick finds targets, RefreshAll builds the panels.
      const [caller, called] = source.name === 'DemoRaids' ? [own[1], own[0]] : [own[0], own[1]]
      caller.time += called.time
      caller.memory += called.memory
    }
    const sum = (key: 'ownTime' | 'calls' | 'ownMemory') => own.reduce((total, method) => total + method[key], 0)
    methods.push(...own)
    assemblies.push({ id: source.name, name: source.name, baseName: source.name, kind: source.kind, time: sum('ownTime'), calls: sum('calls'), memory: sum('ownMemory'), exceptions: 0 })
  }

  const types = TYPES.map(([name, perSecond, size]): TypeRecord => {
    const count = Math.round(perSecond * SECONDS * (isFixed && size > 40_000 ? 0.07 : 1))
    return { name, count, memory: count * size, instanceSize: Math.min(size, 40) }
  })

  return { duration: SECONDS, isDifference: false, assemblies, methods, types, gc: isFixed ? { count: 3, time: 41_000 } : { count: 7, time: 104_000 } }
}
