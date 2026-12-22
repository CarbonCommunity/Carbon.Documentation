import type { DataSource, DataSourceKind, ListDataSource, TextDataSource } from '../model/types'
import { byId, dataSources, elements, nextSourceId } from './document'
import { ensureLayout } from './layouts'

/** Next generic data-source name: "Data N" past the highest existing one. */
function nextDataSourceName(): string {
  let max = 0
  for (const ds of dataSources.value) {
    const m = /^Data (\d+)$/.exec(ds.name)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `Data ${max + 1}`
}

/** Create a data source of the given kind (text default) and return it. */
export function addDataSource(kind: DataSourceKind = 'text', name?: string): DataSource {
  ensureLayout() // a data source needs a layout to live in too
  const id = nextSourceId()
  const finalName = name ?? nextDataSourceName()
  const ds: DataSource =
    kind === 'list'
      ? ({
          id,
          name: finalName,
          kind: 'list',
          // Realistic starter rows (real Rust item ids) so a repeat previews like actual game data.
          typeName: 'Entry',
          columns: [
            { key: 'Title', kind: 'text' },
            { key: 'ItemId', kind: 'itemid' },
            { key: 'Amount', kind: 'text' },
          ],
          items: [
            { Title: 'Stone', ItemId: '-2099697608', Amount: 'x1000' },
            { Title: 'Wood', ItemId: '-151838493', Amount: 'x1000' },
            { Title: 'Metal Fragments', ItemId: '69511070', Amount: 'x500' },
          ],
        } satisfies ListDataSource)
      : ({ id, name: finalName, kind: 'text', value: 'Text' } satisfies TextDataSource)
  dataSources.value.push(ds)
  return ds
}

type DataSourcePatch = Partial<Pick<TextDataSource, 'name' | 'value'>> & Partial<Pick<ListDataSource, 'typeName' | 'columns' | 'items'>>

/** Patch a data source's fields. The inspector only sends keys valid for the source's kind. */
export function updateDataSource(id: string, patch: DataSourcePatch) {
  const ds = dataSources.value.find((d) => d.id === id)
  if (!ds) return
  if (patch.name !== undefined) ds.name = patch.name
  if (ds.kind === 'text' && patch.value !== undefined) ds.value = patch.value
  if (ds.kind === 'list') {
    if (patch.typeName !== undefined) ds.typeName = patch.typeName
    if (patch.columns !== undefined) ds.columns = patch.columns
    if (patch.items !== undefined) ds.items = patch.items
  }
}

/** Delete a data source and clear any element bindings that referenced it (no dangling ids). */
export function removeDataSource(id: string) {
  dataSources.value = dataSources.value.filter((d) => d.id !== id)
  for (const el of elements.value) {
    if (el.repeat?.source === id) el.repeat = null
    if (!el.bindings) continue
    for (const key of Object.keys(el.bindings)) if (el.bindings[key] === id) delete el.bindings[key]
    if (Object.keys(el.bindings).length === 0) delete el.bindings
  }
}

/** Point a layout container's repeat at a list source (or null to stop repeating). */
export function setRepeat(containerId: string, sourceId: string | null) {
  const el = byId.value.get(containerId)
  if (!el || el.type !== 'container') return
  el.repeat = sourceId ? { source: sourceId } : null
}

/** Bind (columnKey) or unbind (null) an element prop to a column of the enclosing repeat's list. */
export function setItemBinding(elId: string, propPath: string, columnKey: string | null) {
  const el = byId.value.get(elId)
  if (!el) return
  if (columnKey) {
    if (!el.itemBindings) el.itemBindings = {}
    el.itemBindings[propPath] = columnKey
  } else if (el.itemBindings) {
    delete el.itemBindings[propPath]
    if (Object.keys(el.itemBindings).length === 0) delete el.itemBindings
  }
}

/** The list source a member of a repeating container's template is stamped from, or null. Climbs to
 *  the nearest ancestor container that has both a layout and a repeat. */
export function repeatSourceOf(elId: string): ListDataSource | null {
  let cur = byId.value.get(elId)?.parentId ?? null
  while (cur) {
    const el = byId.value.get(cur)
    if (!el) return null
    if (el.type === 'container' && el.props.layout && el.repeat?.source) {
      const ds = dataSources.value.find((d) => d.id === el.repeat!.source)
      return ds?.kind === 'list' ? ds : null
    }
    cur = el.parentId
  }
  return null
}

/** Bind (dsId) or unbind (null) an element prop to a data source. */
export function setBinding(elId: string, propPath: string, dsId: string | null) {
  const el = byId.value.get(elId)
  if (!el) return
  if (dsId) {
    if (!el.bindings) el.bindings = {}
    el.bindings[propPath] = dsId
  } else if (el.bindings) {
    delete el.bindings[propPath]
    if (Object.keys(el.bindings).length === 0) delete el.bindings
  }
}
