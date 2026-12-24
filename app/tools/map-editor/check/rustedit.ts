import { itemByName, itemsState, loadItems } from '../../layout-designer/state/items'
import type { MapDocument } from '../model/document'
import { countOld, takeOver } from '../model/rustedit-convert'
import { HAS_NEXT_CARBON } from '../model/awaited'
import type { CheckSource } from './checks'

/** What a map was left without when its data was taken over. Taking it back brings the data back, and this isn't said then. */
const leftOf = new WeakMap<MapDocument, string[]>()

const count = (n: number, one: string, many: string) => (n ? [`${n.toLocaleString('en-US')} ${n === 1 ? one : many}`] : [])
const listed = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '')

async function use({ document, prefabs }: CheckSource) {
  await loadItems()
  for (let i = 0; itemsState.value === 'loading' && i < 100; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  if (itemsState.value !== 'ready') throw new Error('The list of Rust’s items couldn’t be loaded. Check your internet connection and try again.')
  leftOf.set(document, takeOver(document, (name) => itemByName(name)?.Id, (id) => prefabs.pathOf(id)))
}

/** Maps made with RustEdit have wires, loot and more in a form only its extension reads. */
export function checkRustEdit(source: CheckSource) {
  const { document, onFinding } = source
  const old = countOld(document)
  if (!old) {
    const left = leftOf.get(document)
    if (left?.length && document.logic.size) onFinding({ id: 'rustedit-left', level: 'warn', title: 'Not everything from RustEdit came along', text: left.join(' ') })
    return
  }
  const { wires, devices, bradleys, ship, loot, shops, npcs, objects, isLocked } = old
  const kinds = [...(wires || devices ? ['wiring'] : []), ...(bradleys || ship ? ['routes'] : []), ...(loot ? ['loot'] : []), ...(shops ? ['shops'] : []), ...(npcs ? ['NPCs'] : []), ...(objects ? ['objects'] : [])]
  if (!kinds.length) {
    if (isLocked) onFinding({ id: 'rustedit-locked', level: 'info', title: 'RustEdit locked part of this map', text: 'Its doors, wires and NPCs can’t be read here, so you don’t see them. They stay as they are, and a server needs RustEdit’s extension for them.' })
    return
  }
  const parts = [
    ...count(wires, 'wire', 'wires'),
    ...(wires ? [] : count(devices, 'device with settings', 'devices with settings')),
    ...count(bradleys, 'Bradley route', 'Bradley routes'),
    ...(ship ? ['a route for the cargo ship'] : []),
    ...count(loot, 'loot list', 'loot lists'),
    ...count(shops, 'shop', 'shops'),
    ...count(npcs, 'NPC', 'NPCs'),
    ...count(objects, 'object that isn’t shown yet', 'objects that aren’t shown yet'),
  ]
  if (!HAS_NEXT_CARBON) {
    onFinding({ id: 'rustedit', level: 'info', title: `This map has ${listed(kinds)} made with RustEdit`, text: `${listed(parts)}. They stay in the map and follow what you move, copy or delete. A server needs RustEdit’s extension for them.` })
    return
  }
  onFinding({
    id: 'rustedit',
    level: 'warn',
    title: `This map has ${listed(kinds)} made with RustEdit`,
    text: `${listed(parts)}. Only RustEdit’s extension runs them. Carbon can do it instead, and you can change them here. RustEdit’s own data then leaves the map, so nothing happens twice. You can undo it.`,
    fix: { name: 'Use it with Carbon', run: () => use(source) },
  })
}
