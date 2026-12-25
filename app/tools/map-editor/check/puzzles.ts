import { prefabId } from '../../server/protocol'
import type { CheckSource } from './checks'

const SWITCHES = 'assets/prefabs/io/electric/switches/'
const READERS = new Set([`${SWITCHES}cardreader.prefab`].map(prefabId))
const CONTROLLERS = new Set([`${SWITCHES}doormanipulator.prefab`, `${SWITCHES}doormanipulator.invisible.prefab`, 'assets/prefabs/deployable/playerioents/doormanipulators/doorcontroller.deployed.prefab'].map(prefabId))
const DOOR = /door|gate|shutter|hatch/i
/** The game looks for one within a metre of the controller, but from its sides. This is how far its hinge may be from there (m). */
const REACH = 5

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** Card readers and doors that can't do anything. Those inside of monuments aren't objects of the map, and look after themselves. */
export function checkPuzzles({ document, prefabs, onFinding }: CheckSource) {
  // The wires are still in RustEdit's data then, and nothing here would have one.
  if ([...document.old.values()].some((x) => x.things?.length)) return
  const readers: number[] = []
  const controllers: number[] = []
  for (const { key, prefab } of document.objects.values()) {
    if (READERS.has(prefab)) readers.push(key)
    else if (CONTROLLERS.has(prefab)) controllers.push(key)
  }
  if (!readers.length && !controllers.length) return
  const fed = new Set<number>()
  const feeding = new Set<number>()
  const powered = new Set<number>()
  for (const x of document.logic.values()) {
    if (x.kind === 'wire') {
      feeding.add(x.from)
      fed.add(x.to)
    } else if (x.kind === 'options' && x.isPowered) powered.add(x.object)
  }
  const dead = [...readers, ...controllers].filter((x) => !fed.has(x) && !powered.has(x))
  if (dead.length) onFinding({ id: 'puzzle-power', level: 'warn', title: `${count(dead.length, 'card reader or door controller gets', 'card readers or door controllers get')} no power`, text: 'Nothing leads to them, so cards don’t work there and doors stay as they are. Connect them under Logic, Wires.', keys: dead })
  const idle = readers.filter((x) => !feeding.has(x))
  if (idle.length) onFinding({ id: 'puzzle-idle', level: 'warn', title: `${count(idle.length, 'card reader opens', 'card readers open')} nothing`, text: 'No wire leads on from there. Connect them to the door controller of the door they are for.', keys: idle })

  if (!controllers.length || !prefabs.isKnown.value) return
  const doors = [...document.objects.values()].filter((x) => {
    const path = prefabs.pathOf(x.prefab)
    return !!path && !CONTROLLERS.has(x.prefab) && DOOR.test(path.slice(path.lastIndexOf('/') + 1))
  })
  const alone = controllers.filter((key) => {
    const [x, y, z] = document.objects.get(key)!.position
    return !doors.some(({ position }) => Math.hypot(position[0] - x, position[1] - y, position[2] - z) < REACH)
  })
  if (alone.length) onFinding({ id: 'puzzle-door', level: 'warn', title: `${count(alone.length, 'door controller has', 'door controllers have')} no door`, text: 'There is no door close by. The game takes the closest one within a metre.', keys: alone })
}
