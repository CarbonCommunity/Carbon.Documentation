import { MONUMENTS, WORLD_SIZE, heightAt } from './world'

export interface DemoEntity {
  netId: bigint
  name: string
  shortName: string
  type: string
  /** From what it is attached to, if it is. */
  position: number[]
  rotation: number[]
  parent?: DemoEntity
  owner: bigint
  skin: bigint
  health: number
  maxHealth: number
  vitals: number[]
}

type Kind = readonly [path: string, type: string, maxHealth: number]

const kind = (path: string, type: string, maxHealth: number): Kind => [`assets/${path}.prefab`, type, maxHealth]

const BLOCKS = 'prefabs/building core'
const FOUNDATION = kind(`${BLOCKS}/foundation/foundation`, 'BuildingBlock', 500)
const WALL = kind(`${BLOCKS}/wall/wall`, 'BuildingBlock', 500)
const DOORWAY = kind(`${BLOCKS}/wall.doorway/wall.doorway`, 'BuildingBlock', 500)
const FLOOR = kind(`${BLOCKS}/floor/floor`, 'BuildingBlock', 250)
const DOOR = kind('prefabs/building/door.hinged/door.hinged.metal', 'Door', 250)

/** What stands in a base, and one in how many bases has it. */
const FURNITURE: [kind: Kind, every: number][] = [
  [kind('prefabs/deployable/tool cupboard/cupboard.tool.deployed', 'BuildingPrivlidge', 100), 1],
  [kind('prefabs/deployable/large wood storage/box.wooden.large', 'BoxStorage', 300), 1],
  [kind('prefabs/deployable/woodenbox/woodbox_deployed', 'BoxStorage', 150), 2],
  [kind('prefabs/deployable/furnace/furnace', 'BaseOven', 500), 1],
  [kind('prefabs/deployable/sleeping bag/sleepingbag_leather_deployed', 'SleepingBag', 200), 1],
  [kind('prefabs/deployable/tier 2 workbench/workbench2.deployed', 'Workbench', 750), 2],
  [kind('prefabs/npc/autoturret/autoturret_deployed', 'AutoTurret', 1000), 2],
  [kind('prefabs/deployable/single shot trap/guntrap.deployed', 'GunTrap', 300), 3],
  [kind('prefabs/npc/flame turret/flameturret.deployed', 'FlameTurret', 300), 4],
  [kind('prefabs/npc/sam_site_turret/sam_site_turret_deployed', 'SamSite', 1000), 6],
  [kind('prefabs/deployable/windmill/generator.wind.scrap', 'ElectricWindmill', 500), 4],
  [kind('prefabs/deployable/ceiling light/ceilinglight.deployed', 'CeilingLight', 100), 2],
  [kind('prefabs/deployable/vendingmachine/vendingmachine.deployed', 'VendingMachine', 1250), 5],
  [kind('prefabs/deployable/locker/locker.deployed', 'Locker', 400), 3],
  [kind('prefabs/deployable/planters/planter.large.deployed', 'PlanterBox', 200), 3],
]

const LOOT = [
  kind('bundled/prefabs/radtown/crate_normal', 'LootContainer', 100),
  kind('bundled/prefabs/radtown/crate_normal_2', 'LootContainer', 100),
  kind('bundled/prefabs/radtown/crate_elite', 'LootContainer', 100),
  kind('bundled/prefabs/radtown/oil_barrel', 'LootContainer', 50),
]
const HACKABLE = kind('prefabs/deployable/chinooklockedcrate/codelockedhackablecrate', 'HackableLockedCrate', 100)
const SCIENTIST = kind('rust.ai/agents/npcplayer/humannpc/scientist/scientistnpc_roam', 'ScientistNPC', 150)

const MINICOPTER = kind('content/vehicles/minicopter/minicopter.entity', 'Minicopter', 750)
const FUEL = kind('content/vehicles/minicopter/subents/fuel_storage', 'StorageContainer', 100)

/** Spread over the land, and how many. */
const WILD: [kind: Kind, amount: number][] = [
  [kind('bundled/prefabs/autospawn/resource/loot/loot-barrel-1', 'LootContainer', 50), 130],
  [kind('bundled/prefabs/autospawn/resource/loot/loot-barrel-2', 'LootContainer', 50), 120],
  [kind('bundled/prefabs/autospawn/resource/ores/stone-ore', 'OreResourceEntity', 500), 210],
  [kind('bundled/prefabs/autospawn/resource/ores/metal-ore', 'OreResourceEntity', 500), 180],
  [kind('bundled/prefabs/autospawn/resource/ores/sulfur-ore', 'OreResourceEntity', 500), 150],
  [kind('bundled/prefabs/autospawn/collectable/hemp/hemp-collectable', 'CollectibleEntity', 100), 160],
  [kind('bundled/prefabs/autospawn/resource/v3_temp_forest/birch_big_temp', 'TreeEntity', 1000), 420],
  [kind('rust.ai/agents/bear/bear', 'Bear', 400), 22],
  [kind('content/vehicles/horse/ridablehorse', 'RidableHorse', 400), 14],
  [kind('content/vehicles/scrap heli carrier/scraptransporthelicopter', 'ScrapTransportHelicopter', 1000), 3],
  [kind('content/vehicles/modularcar/3module_car_spawned.entity', 'ModularCar', 600), 9],
]

const between = (from: number, to: number) => from + Math.random() * (to - from)

/** Bases with their owners, monuments with loot and guards, and the wild in between. */
export function worldEntities(owners: bigint[], spot: () => { x: number; y: number }) {
  const all: DemoEntity[] = []

  function add([name, type, maxHealth]: Kind, position: number[], turn = Math.round(between(0, 360)), more: Partial<DemoEntity> = {}) {
    const entity: DemoEntity = {
      netId: BigInt(91_000 + all.length * 53),
      name,
      shortName: name.slice(name.lastIndexOf('/') + 1, -'.prefab'.length),
      type,
      position,
      rotation: [0, turn, 0],
      owner: 0n,
      skin: 0n,
      health: Math.round(maxHealth * between(0.4, 1)),
      maxHealth,
      vitals: [],
      ...more,
    }
    all.push(entity)
    return entity
  }

  owners.forEach((owner, base) => {
    const { x, y } = spot()
    const ground = heightAt(x, y) + 0.5
    const [left, bottom] = [(x - 0.5) * WORLD_SIZE, (y - 0.5) * WORLD_SIZE]
    const by = { owner }
    const [columns, rows] = [2 + (base % 3), 2 + (base % 2)]
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        const [east, north] = [left + column * 3, bottom + row * 3]
        add(FOUNDATION, [east, ground, north], 0, by)
        add(FLOOR, [east, ground + 3, north], 0, by)
        if (column === 0) add(WALL, [east - 1.5, ground, north], 180, by)
        if (column === columns - 1) add(WALL, [east + 1.5, ground, north], 0, by)
        if (row === 0) add(column === 0 ? DOORWAY : WALL, [east, ground, north - 1.5], 90, by)
        if (row === rows - 1) add(WALL, [east, ground, north + 1.5], 270, by)
      }
    }
    add(DOOR, [left, ground, bottom - 1.5], 90, by)
    FURNITURE.forEach(([what, every], i) => {
      if ((base + i) % every === 0) add(what, [left + between(-1, columns * 3 - 2), ground, bottom + between(-1, rows * 3 - 2)], (i % 4) * 90, by)
    })
    if (base % 3 === 0) add(FUEL, [0, 0.25, -0.6], 0, { parent: add(MINICOPTER, [left + 9, heightAt(x + 9 / WORLD_SIZE, y), bottom + 4]) })
  })

  const scatter = (what: Kind, x: number, y: number, reach: number) => {
    const [a, b] = [x + between(-reach, reach), y + between(-reach, reach)]
    add(what, [(a - 0.5) * WORLD_SIZE, Math.max(0, heightAt(a, b)), (b - 0.5) * WORLD_SIZE])
  }
  for (const { x, y } of MONUMENTS) {
    for (let i = 0; i < 14; i++) scatter(LOOT[i % LOOT.length], x, y, 0.022)
    for (let i = 0; i < 5; i++) scatter(SCIENTIST, x, y, 0.022)
    scatter(HACKABLE, x, y, 0.008)
  }
  for (const [what, amount] of WILD) {
    for (let i = 0; i < amount; i++) {
      const { x, y } = spot()
      scatter(what, x, y, 0)
    }
  }
  return all
}

/** Where it is on the map, also when it's attached to something. */
export function worldPosition({ position: [x, y, z], parent }: DemoEntity): number[] {
  if (!parent) return [x, y, z]
  const [left, up, forward] = worldPosition(parent)
  const turn = (parent.rotation[1] * Math.PI) / 180
  return [left + x * Math.cos(turn) + z * Math.sin(turn), up + y, forward - x * Math.sin(turn) + z * Math.cos(turn)]
}
