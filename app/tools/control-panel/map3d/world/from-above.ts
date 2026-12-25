import { computed, type Ref, type ShallowRef, shallowRef } from 'vue'
import { routeKind } from '../../../map-editor/model/routes'
import { MapPicture } from '../../../map-editor/terrain/map-picture'
import type { MapFromAbove } from '../../../map-editor/ui/map-from-above'
import type { MapScene } from '../render/map-scene'
import type { TerrainField } from '../render/terrain-field'
import type { MapPath } from './map-data'
import type { useWorld } from './use-world'

/** Where a server doesn't tell what the ground is, all of it is grass. */
const GRASS = 4

function pictureOf(field: TerrainField) {
  return new MapPicture(() => {
    const { heights, heightRes, water, waterRes, splatTextures, size } = field
    // Four layers in each, next to each other.
    const splats = splatTextures?.map((x) => x.image.data as Uint8Array)
    return {
      size: size[0],
      height: { res: heightRes, at: (cell) => heights![cell] },
      water: water && { res: waterRes, at: (cell) => water[cell] },
      splat: { res: splatTextures?.[0].image.width ?? 1024, share: splats ? (layer, cell) => splats[layer >> 2][cell * 4 + (layer & 3)] : (layer) => (layer === GRASS ? 255 : 0) },
    }
  })
}

const nodesOf = ({ points }: MapPath) => Array.from({ length: points.length / 3 }, (_, i) => points.subarray(i * 3, i * 3 + 3))

/** The server's map for the view from above. Null until all of the land is there. */
export function useMapFromAbove(session: ReturnType<typeof useWorld>, scene: ShallowRef<MapScene | null>, name: Readonly<Ref<string>>) {
  const { world, step, client, hasWholeMap } = session
  const lines = shallowRef<MapPath[]>([])
  /** Whose roads those are. */
  const from = shallowRef<unknown>(null)

  /** Only for those who look at it, as the 3D map asks for them on its own. */
  async function loadPaths() {
    const { value: data } = client
    if (!data || !hasWholeMap.value || from.value === data) return
    from.value = data
    lines.value = []
    const found = await data.paths().catch(() => null)
    if (client.value !== data) return
    if (found) lines.value = found
    else from.value = null
  }

  const map = computed<MapFromAbove | null>(() => {
    const { value: info } = world
    const field = scene.value?.field
    if (!info || !field || step.value !== 'ready') return null
    return {
      name: name.value,
      size: info.size,
      picture: pictureOf(field),
      heightAt: (x, z) => field.heightAt(x, z),
      isSea: (x, z) => field.sea.has(x, z),
      places: computed(() => info.monuments.filter((x) => x.label)),
      paths: computed(() => (from.value === client.value ? lines.value.map((path) => ({ kind: routeKind(path), width: path.width, nodes: nodesOf(path) })) : [])),
    }
  })
  return { map, loadPaths }
}
