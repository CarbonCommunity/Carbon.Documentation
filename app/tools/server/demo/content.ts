import type { LogType } from '../calls'

export interface DemoPlugin {
  name: string
  file: string
  version: string
  author: string
  description: string
  permissions: string[]
  hooks: string[]
}

export const DEMO_PLUGINS: DemoPlugin[] = [
  { name: 'Homes', file: 'Homes.cs', version: '2.3.1', author: 'Maren', description: 'Players can set a home and come back to it.', permissions: ['homes.use', 'homes.vip', 'homes.admin'], hooks: ['OnServerInitialized', 'OnPlayerConnected', 'CanBuild', 'OnEntityKill'] },
  { name: 'Starter Kit', file: 'StarterKit.cs', version: '1.4.0', author: 'Pike', description: 'Gives new players a set of tools.', permissions: ['starterkit.use', 'starterkit.edit'], hooks: ['OnPlayerRespawned', 'OnPlayerConnected'] },
  { name: 'Night Skip', file: 'NightSkip.cs', version: '1.0.6', author: 'Maren', description: 'Players vote to skip the night.', permissions: ['nightskip.vote'], hooks: ['OnTick', 'OnPlayerChat'] },
  { name: 'Loot Tables', file: 'LootTables.cs', version: '4.1.2', author: 'Osric', description: 'Changes what crates and barrels hold.', permissions: ['loottables.edit'], hooks: ['OnLootSpawn', 'OnEntitySpawned', 'OnServerInitialized'] },
  { name: 'Raid Alarm', file: 'RaidAlarm.cs', version: '0.9.3', author: 'Tove', description: 'Tells the owner when their base is attacked.', permissions: ['raidalarm.use'], hooks: ['OnEntityTakeDamage', 'OnEntityDeath'] },
  { name: 'Welcome', file: 'Welcome.cs', version: '1.0.0', author: 'You', description: 'Greets everyone who joins.', permissions: [], hooks: ['OnPlayerConnected'] },
]

export const DEMO_MODULES = [{ name: 'VanishModule', permissions: ['vanish.allow', 'vanish.unlock'] }]

export const NAMES = ['Birchwood', 'mossy_oak', 'Rook', 'Tin Can Tom', 'Lumen', 'Quarryhand', 'nettle', 'Old Salt', 'Junebug', 'Halfpipe', 'Kestrel', 'BarrelBandit', 'Ferrous', 'pine.tar', 'Dustin', 'Wren', 'Copperhead', 'Sable', 'Tumbleweed', 'Gravel', 'marsh', 'Ozark', 'Flint & Steel', 'Pebble']

export const CHATTER = [
  'anyone selling low grade?',
  'who took my horse',
  'outpost has cheap metal right now',
  'gg on the heli',
  'is the wipe on thursday?',
  'need one more for the dome',
  'can an admin check the airfield, a card is stuck',
  'thanks for the scrap',
  'night vote please',
  'bandit camp shop at F8 restocked',
  'whoever lives at the lighthouse, your door is open',
  'lag is gone, nice',
]

export const LOGS: [type: LogType, text: string][] = [
  ['Log', 'Saved 21,408 ents, cache(0.01), write(0.05), disk(0.02).'],
  ['Log', 'Saving complete'],
  ['Log', '[event] assets/prefabs/npc/cargo plane/cargo_plane.prefab'],
  ['Log', '[Loot Tables] Refilled 312 crates'],
  ['Log', '[Homes] Saved 148 homes'],
  ['Log', '[event] assets/prefabs/npc/patrol helicopter/patrolhelicopter.prefab'],
  ['Warning', '[Raid Alarm] No answer from the web request after 30s'],
  ['Warning', 'Calling \'OnTick\' on \'Night Skip v1.0.6\' took longer than 100ms'],
  ['Error', 'Failed to call hook \'OnEntityTakeDamage\' on plugin \'Raid Alarm v0.9.3\' (NullReferenceException: Object reference not set to an instance of an object)'],
]

export const PREFABS = [
  ['assets/prefabs/deployable/large wood storage/box.wooden.large.prefab', 'box.wooden.large', 'BoxStorage', 300],
  ['assets/prefabs/deployable/tool cupboard/cupboard.tool.deployed.prefab', 'cupboard.tool.deployed', 'BuildingPrivlidge', 100],
  ['assets/prefabs/building/door.hinged/door.hinged.metal.prefab', 'door.hinged.metal', 'Door', 250],
  ['assets/prefabs/npc/autoturret/autoturret_deployed.prefab', 'autoturret_deployed', 'AutoTurret', 1000],
  ['assets/prefabs/deployable/furnace/furnace.prefab', 'furnace', 'BaseOven', 500],
  ['assets/content/vehicles/minicopter/minicopter.entity.prefab', 'minicopter.entity', 'Minicopter', 750],
  ['assets/rust.ai/agents/bear/bear.prefab', 'bear', 'Bear', 400],
  ['assets/bundled/prefabs/radtown/crate_normal.prefab', 'crate_normal', 'LootContainer', 100],
] as const

/** Item, ID, amount, how worn it is. */
export type DemoItem = [shortName: string, id: number, amount: number, condition?: number]

/** `backpack` is what is in the large backpack they wear. */
export const LOADOUTS: { main: DemoItem[]; belt: DemoItem[]; wear: DemoItem[]; backpack?: DemoItem[] }[] = [
  {
    main: [['wood', -151838493, 4200], ['stones', -2099697608, 2870], ['metal.fragments', 69511070, 1340], ['lowgradefuel', -946369541, 188], ['scrap', -932201673, 412], ['ammo.rifle', -1211166256, 128], ['cloth', -858312878, 260], ['photo', 62577426, 1], ['note', 1414245162, 1]],
    belt: [['rifle.ak', 1545779598, 1, 0.74], ['syringe.medical', 1079279582, 6], ['building.planner', 1525520776, 1], ['hammer', 200773292, 1, 0.9]],
    wear: [['metal.facemask', -194953424, 1, 0.66], ['metal.plate.torso', 1110385766, 1, 0.81], ['hoodie', 1751045826, 1, 0.95], ['pants', 237239288, 1, 0.92], ['shoes.boots', -1549739227, 1, 0.88]],
    backpack: [['metal.refined', 317398316, 85], ['ammo.pistol', 785728077, 96], ['corn', 1367190888, 12], ['sunglasses', 352321488, 1, 0.6]],
  },
  {
    main: [['wood', -151838493, 830], ['stones', -2099697608, 440], ['mushroom', -1962971928, 9], ['cloth', -858312878, 74]],
    belt: [['rock', 963906841, 1, 0.8], ['bow.hunting', 1443579727, 1, 0.55], ['arrow.wooden', -1234735557, 24], ['bandage', -2072273936, 3]],
    wear: [['burlap.shirt', 602741290, 1, 0.7], ['burlap.trousers', 1992974553, 1, 0.64]],
  },
]
