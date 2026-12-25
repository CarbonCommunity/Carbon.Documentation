import type { PaintContext } from '../model/paint'
import { byId, childrenOf, dataSources } from './document'
import { iconOfId } from './items'
import { measureText } from './measure'

/** Reads the open layout, so what uses it draws again when something changes. */
export const paintContext: PaintContext = {
  get sources() {
    return dataSources.value
  },
  itemIcon: iconOfId,
  byId: (id) => byId.value.get(id),
  childrenOf,
  measure: measureText,
}
