import type { PaintContext } from '../model/paint'
import { byId, childrenOf, dataSources } from './document'
import { itemById, itemIcon } from './items'
import { measureText } from './measure'

/** Reads the open layout, so what uses it draws again when something changes. */
export const paintContext: PaintContext = {
  get sources() {
    return dataSources.value
  },
  itemIcon: (id) => itemIcon(itemById(id)),
  byId: (id) => byId.value.get(id),
  childrenOf,
  measure: measureText,
}
