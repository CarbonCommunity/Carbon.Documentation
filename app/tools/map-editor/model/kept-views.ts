import { computed, type Ref, ref, watch } from 'vue'
import type { Pose } from '../../control-panel/map3d/render/navigation'

const KEY = 'map-editor-views'
/** The maps used longest ago are forgotten first. */
const MOST_MAPS = 50

type Views = Record<string, Pose>
/** What tells maps apart here. */
interface Named {
  size: number
  name: Readonly<Ref<string>>
}

function load(): Record<string, Views> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

/** Places to come back to, by a number from 1 to 9. Each map has its own, and finds them again when its file is opened later. */
export function useKeptViews(document: Readonly<Ref<Named | null>>) {
  const kept = ref<Views>({})
  const nameOf = (map: Named) => `${map.size}|${map.name.value}`

  function store(name: string, views: Views) {
    const { [name]: _, ...others } = load()
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(others), [name, views]].slice(-MOST_MAPS))))
    } catch {
      // Then they last until the page closes.
    }
  }

  watch(
    [document, () => document.value && nameOf(document.value)] as const,
    ([map, name], [lastMap]) => {
      if (!map || !name) return
      // With another name it's still the same map.
      if (map === lastMap && Object.keys(kept.value).length) store(name, kept.value)
      else kept.value = load()[name] ?? {}
    },
    { immediate: true }
  )

  return {
    kept,
    /** The first number that is free, or the last one. */
    free: computed(() => [1, 2, 3, 4, 5, 6, 7, 8].find((x) => !kept.value[x]) ?? 9),
    keep(number: number, pose: Pose) {
      kept.value = { ...kept.value, [number]: pose }
      if (document.value) store(nameOf(document.value), kept.value)
    },
  }
}
