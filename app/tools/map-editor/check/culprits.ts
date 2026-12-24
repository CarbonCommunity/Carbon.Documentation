import type { AssetClient } from '../../rust-files/client'
import type { MapDocument } from '../model/document'
import type { Prefabs } from '../model/prefabs'

/** Facepunch's wiki lists these: every player gets errors from them as soon as they join. */
const SPLASHES = /^assets\/(bundled\/prefabs\/fx\/water\/(groundsplash|midair_splash)|content\/nature\/rivers\/rock_splash_[abc])\.prefab$/
/** Where the game keeps what moves. Only those have to be looked into. */
const MOVING = /^assets\/(content\/vehicles|prefabs\/npc|rust\.ai|prefabs\/boat|prefabs\/deployable\/(hot air balloon|quarry|oil jack))\/|\/static\/(miningquarry|pumpjack)/

/** What the scripts of vehicles, of animals and NPCs, and of quarries are called. */
const VEHICLES = /^(Minicopter|\w+Helicopter|CH47\w*Controller|RHIB|PTBoat|MotorRowboat|Tugboat|Kayak|PlayerBoat|BaseSubmarine|SubmarineDuo|Snowmobile|Bike|ModularCar|BasicCar|TrainEngine|TrainCar\w*|HotAirBalloon|MagnetCrane|MLRS|BradleyAPC|TravellingVendor|Ballista|BatteringRam|Catapult|SiegeTower)$/
const ALIVE = /^((Scientist|Scarecrow|Gingerbread)NPC2?|(Tunnel|Underwater)Dweller|BanditGuard|Zombie|FrankensteinPet|RidableHorse|Bear|PolarBear|Boar|Chicken|Cow|Sheep|Stag|Wolf2?|Panther|Tiger|Crocodile|SimpleShark|SnakeHazard|Rabbit|Squirrel|Frog|Crabs|Jellyfish|SeaTurtle|BirdFlock|SeagullGroup)$/

export interface Culprits {
  splashes: number[]
  vehicles: number[]
  alive: number[]
  quarries: number[]
}

/** Things that are in the game, but that it isn't made to find on a map. */
export async function findCulprits(document: MapDocument, prefabs: Prefabs, client: AssetClient, breathe: () => Promise<void> | undefined) {
  const found: Culprits = { splashes: [], vehicles: [], alive: [], quarries: [] }
  const kinds = new Map<number, keyof Culprits | null>()
  let i = 0
  for (const { key, prefab } of document.objects.values()) {
    if (!(++i & 1023)) await breathe()
    let kind = kinds.get(prefab)
    if (kind === undefined) kinds.set(prefab, (kind = await kindOf(client, prefabs.pathOf(prefab))))
    if (kind) found[kind].push(key)
  }
  return found
}

async function kindOf(client: AssetClient, path?: string): Promise<keyof Culprits | null> {
  if (!path) return null
  if (SPLASHES.test(path)) return 'splashes'
  if (!MOVING.test(path)) return null
  const entity = (await client.prefabFacts(path).catch(() => null))?.entity ?? ''
  return entity === 'MiningQuarry' ? 'quarries' : VEHICLES.test(entity) ? 'vehicles' : ALIVE.test(entity) ? 'alive' : null
}
