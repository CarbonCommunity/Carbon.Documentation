import { itemByName, itemsState, loadItems } from '../../layout-designer/state/items'
import { isCoded } from '../format/old-names'
import { HAS_NEXT_CARBON } from '../model/awaited'
import type { MapDocument } from '../model/document'
import { countOld, isClosed, type MoveReport, planMove } from '../model/rustedit-convert'
import type { CheckSource, Finding } from './checks'

/** What happened when a map was converted. Taking it back brings the old data back, and this isn't said then. */
const reports = new WeakMap<MapDocument, MoveReport>()

async function hasItems() {
  await loadItems()
  for (let i = 0; itemsState.value === 'loading' && i < 100; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  return itemsState.value === 'ready'
}

const planOf = ({ document, prefabs }: CheckSource, itemOf: (name: string) => number | undefined) => planMove(document, itemOf, (id) => prefabs.pathOf(id))

async function convert(source: CheckSource) {
  if (!(await hasItems())) throw new Error('The list of Rust’s items couldn’t be loaded. Check your internet connection and try again.')
  const { run, ...report } = planOf(source, (name) => itemByName(name)?.Id)
  run()
  reports.set(source.document, report)
}

/** What the editor has no idea of, such as RustScape's pictures on signs, outfits and patrols. */
function strangersOf({ unknown }: MapDocument) {
  const names = unknown.filter((name) => !isCoded({ name, data: new Uint8Array() })).map((x) => `“${x}”`)
  if (names.length < unknown.length) names.push(`${unknown.length - names.length} without a readable name`)
  return names.length ? [{ text: `Data of another editor or plugin, which stays in the map: ${names.join(', ')}.`, keys: [] }] : []
}

function listsOf(document: MapDocument, { moved, left }: MoveReport, good: string, bad: string): Finding['lists'] {
  const lists = [
    { title: good, isGood: true, rows: moved.map(({ name, count, keys }) => ({ text: name, count, keys })) },
    { title: bad, isGood: false, rows: [...left, ...strangersOf(document)].map(({ text, keys }) => ({ text, keys: [...new Set(keys)] })) },
  ]
  return lists.filter((x) => x.rows.length)
}

/** Maps made with RustEdit have wires, loot and more in a form only its extension reads. RustScape writes most of it the same way. */
export async function checkRustEdit(source: CheckSource) {
  const { document, onFinding } = source
  if (isClosed(document)) {
    onFinding({ id: 'rustedit-locked', level: 'info', title: 'Part of this map is locked', text: 'It has a password, or is written in a way the Map Editor can’t read, so it can’t be converted to Carbon. It stays as it is, and a server needs RustEdit’s or RustScape’s extension for it.' })
    return
  }
  const old = countOld(document)
  if (!old) {
    const report = reports.get(document)
    if (report) onFinding({ id: 'converted', level: 'info', isFirst: true, title: 'This map was converted to Carbon', text: 'It no longer needs RustEdit’s or RustScape’s extension for what was converted. Save it under a new name to keep the old file.', lists: listsOf(document, report, 'Converted', 'Not converted') })
    else if (document.unknown.length) onFinding({ id: 'unknown-data', level: 'info', title: 'Some of this map can’t be read here', text: strangersOf(document)[0].text })
    return
  }
  const title = 'This map was made for RustEdit or RustScape'
  if (!HAS_NEXT_CARBON) {
    onFinding({ id: 'rustedit', level: 'info', title, text: 'Its wires, loot, NPCs and the like stay in the map and follow what you move, copy or delete. A server needs RustEdit’s or RustScape’s extension for them.' })
    return
  }
  const isReady = await hasItems()
  // Without the list of items this can't tell which are gone.
  const plan = planOf(source, isReady ? (name) => itemByName(name)?.Id : () => 0)
  onFinding({
    id: 'rustedit',
    level: 'warn',
    isFirst: true,
    title,
    text: `What is listed here needs their extensions. Once it is converted, Carbon runs it and you can change it here. You can undo it.${isReady && !plan.left.length && !document.unknown.length ? ' Nothing in it has to stay behind.' : ''}`,
    lists: listsOf(document, plan, 'Can be converted', 'Can’t be converted'),
    fix: { name: 'Convert to Carbon', run: () => convert(source) },
  })
}
