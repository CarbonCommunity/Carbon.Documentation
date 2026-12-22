import type { PaintContext } from '../model/paint'
import { byId, dataSources } from './document'
import { itemById, itemIcon } from './items'

/** Reads the open layout, so what uses it draws again when something changes. */
export const paintContext: PaintContext = {
  get sources() {
    return dataSources.value
  },
  itemIcon: (id) => itemIcon(itemById(id)),
  byId: (id) => byId.value.get(id),
}
