import { computed, type ComputedRef } from 'vue'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { heightOf } from '../model/grids'
import { namedOn } from '../model/named'
import { routeKind, type RouteKind } from '../model/routes'
import { MapPicture } from '../terrain/map-picture'

export interface PathFromAbove {
  kind: RouteKind
  /** Metres. */
  width: number
  nodes: ArrayLike<number>[]
}

/** What the whole map from above shows, whether it is a file or the one of a server. The parts are only worked out while it is open. */
export interface MapFromAbove {
  name: string
  /** Metres. */
  size: number
  picture: MapPicture
  heightAt: (x: number, z: number) => number
  /** Whether the sea is there where the land is low enough. */
  isSea: (x: number, z: number) => boolean
  /** Those named ? are places nobody knows the name of. */
  places: ComputedRef<{ label: string; position: Vec3 }[]>
  paths: ComputedRef<PathFromAbove[]>
  /** Only where things can be selected. */
  selected?: ComputedRef<Vec3[]>
}

const pictures = new WeakMap<MapDocument, MapPicture>()

function pictureOf(document: MapDocument) {
  const known = pictures.get(document)
  if (known) return known
  const picture = new MapPicture(() => {
    const { height, water, splat } = document.grids
    const cells = splat.res * splat.res
    return {
      size: document.size,
      height: { res: height.res, at: (cell) => heightOf(height.data[cell]) },
      water: { res: water.res, at: (cell) => heightOf(water.data[cell]) },
      splat: { res: splat.res, share: (layer, cell) => splat.data[layer * cells + cell] },
    }
  })
  document.listen({ onGrid: () => picture.spoil() })
  pictures.set(document, picture)
  return picture
}

/** Without the game's files nobody knows which monument it is. */
const NAMELESS = '?'

/** The map that is open in the editor. */
export function fromAbove({ document, prefabs, selected }: Editor, isSea: MapFromAbove['isSea']) {
  return computed<MapFromAbove | null>(() => {
    const { value: map } = document
    if (!map) return null
    return {
      name: map.name.value,
      size: map.size,
      picture: pictureOf(map),
      heightAt: (x, z) => map.heightAt(x, z),
      isSea,
      // Worked out again only when something was placed or taken away.
      places: computed(() => {
        void map.revision.value
        return namedOn(map, prefabs).map(({ label, position }) => ({ label: label === 'Monument' ? NAMELESS : label, position }))
      }),
      paths: computed(() => {
        void map.revision.value
        return [...map.paths.values()].map((path) => ({ kind: routeKind(path), width: path.width, nodes: path.nodes }))
      }),
      selected: computed(() => selected.value.map((x) => x.position)),
    }
  })
}
