import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import { freeZoneName, type MapZone, movedTo, outlineOf, zonesIn } from './zones'

/** What the keys and the buttons do with the zone that is picked. */
let copied: MapZone | null = null

export const isOnZones = (editor: Editor) => editor.tool.value === 'logic' && editor.logic.tab === 'zones'

export function pickedZone(editor: Editor): MapZone | null {
  const item = isOnZones(editor) && editor.logic.key !== null ? editor.document.value?.logic.get(editor.logic.key) : null
  return item?.kind === 'zone' ? item : null
}

export function changeZone(editor: Editor, name: string, change: Partial<MapZone>, series = '') {
  const zone = pickedZone(editor)
  const document = editor.document.value!
  if (zone) document.edit(name, () => document.change('logic', [{ ...zone, ...change }]), series && `${series}-${zone.key}`)
}

/** Zones that send players there keep doing it. */
export function renameZone(editor: Editor, wanted: string) {
  const zone = pickedZone(editor)
  const document = editor.document.value!
  if (!zone || !wanted.trim() || wanted.trim() === zone.name) return
  const zones = zonesIn(document.logic.values())
  const name = freeZoneName(zones, wanted.trim(), zone.key)
  document.edit('Rename zone', () => document.change('logic', [{ ...zone, name }, ...zones.filter((x) => x.key !== zone.key && x.target === zone.name).map((x) => ({ ...x, target: name }))]))
}

export function removeZone(editor: Editor) {
  const zone = pickedZone(editor)
  const document = editor.document.value!
  if (!zone) return
  const leading = zonesIn(document.logic.values()).filter((x) => x.key !== zone.key && x.target === zone.name)
  document.edit('Delete zone', () => document.change('logic', leading.map((x) => ({ ...x, target: '' })), [zone.key]))
  editor.logic.key = null
}

export function copyZone(editor: Editor) {
  copied = pickedZone(editor)
}

/** At a place, or right next to where it was. */
function add(editor: Editor, zone: MapZone, at: Vec3 | null, name: string) {
  const document = editor.document.value!
  const xs = outlineOf(zone).map((x) => x[0])
  const [x, z] = at ? [at[0], at[2]] : [zone.position[0] + (Math.max(...xs) - Math.min(...xs)) * 1.05, zone.position[2]]
  const made = { ...movedTo(zone, x, z, (px, pz) => document.heightAt(px, pz)), key: document.nextKey(), name: freeZoneName(zonesIn(document.logic.values()), zone.name) }
  document.edit(name, () => document.change('logic', [made]))
  editor.logic.key = made.key
}

export function pasteZone(editor: Editor) {
  if (copied) add(editor, copied, editor.spot.value?.position ?? null, 'Paste zone')
}

export function duplicateZone(editor: Editor) {
  const zone = pickedZone(editor)
  if (zone) add(editor, zone, null, 'Duplicate zone')
}

/** The keys that mean something else while zones are being edited. Gives whether it was one of them. */
export function onZoneKey(editor: Editor, { code, key, ctrlKey, metaKey, shiftKey, altKey }: KeyboardEvent) {
  if (!isOnZones(editor) || editor.logic.isDrawing || altKey || shiftKey) return false
  const zone = pickedZone(editor)
  if (ctrlKey || metaKey) {
    if (code === 'KeyV' && copied) pasteZone(editor)
    else if (!zone) return false
    else if (code === 'KeyC' && !getSelection()?.toString()) copyZone(editor)
    else if (code === 'KeyX') (copyZone(editor), removeZone(editor))
    else if (code === 'KeyD') duplicateZone(editor)
    else return false
    return true
  }
  // With points of an outline picked, it's these that go.
  if ((key !== 'Delete' && key !== 'Backspace') || !zone || editor.nodes.value.size) return false
  removeZone(editor)
  return true
}
