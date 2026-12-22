import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { entityKinds, entityPlaces, searchEntities, type EntityFilter, type EntityKind, type EntityPlace } from '../../server/calls'
import { CallError } from '../../server/link'
import { usePanel } from '../panel'
import { messageOf } from '../toasts'
import { categoryOf, searchKinds } from './kinds'

/** The most that is put on the map at once. */
export const MAX_PLACES = 10_000
/** The most an older server gives. */
const MAX_OLDER = 200
const RANGE = /^\s*(-?[\d.]+)[ ,]+(-?[\d.]+)[ ,]+(-?[\d.]+)\s*:\s*([\d.]+)\s*(?::\s*(.*))?$/

/**
 * What is in the world. The server says which prefabs there are, searching those happens here, and the
 * places of what is left come from the server again. Older servers can only look for a part of a name.
 */
export function useEntities() {
  const { session } = usePanel()
  const search = ref('')
  const category = ref('')
  /** The prefab whose entities are listed. */
  const opened = ref<number | null>(null)
  const filter = reactive<EntityFilter>({})
  const isOlder = ref(false)

  const kinds = shallowRef<EntityKind[] | null>(null)
  const places = shallowRef<EntityPlace[]>([])
  /** How many there are of what is shown, also when that's too many to get. */
  const total = ref(0)
  const isLoading = ref(false)
  const problem = ref('')

  /** Coordinates and a distance, like 120 10 -340:50. */
  const range = computed(() => RANGE.exec(search.value))
  const text = computed(() => (range.value ? (range.value[5] ?? '') : search.value).trim())

  const matching = computed(() => (kinds.value ? searchKinds(kinds.value, isOlder.value ? '' : text.value) : []))
  /** How many of each category fit the search. */
  const counts = computed(() => {
    const result = new Map<string, number>()
    for (const kind of matching.value) {
      const { id } = categoryOf(kind)
      result.set(id, (result.get(id) ?? 0) + kind.count)
    }
    return result
  })
  const shown = computed(() => (category.value ? matching.value.filter((x) => categoryOf(x).id === category.value) : matching.value))
  const kindById = computed(() => new Map(kinds.value?.map((x) => [x.prefabId, x])))
  const openedKind = computed(() => (opened.value === null ? undefined : kindById.value.get(opened.value)))

  // ---------- Asking the server ----------

  let isGone = false
  onUnmounted(() => (isGone = true))
  /** Goes up with every question, so a late answer to an earlier one can't win. */
  let askedKinds = 0
  let askedPlaces = 0
  /** Everything an older server found. */
  let found: EntityPlace[] = []

  async function loadKinds() {
    const current = ++askedKinds
    const isStale = () => isGone || current !== askedKinds
    problem.value = ''
    isLoading.value = true
    try {
      if (!isOlder.value) {
        try {
          const next = await entityKinds(session.link, filter)
          if (isStale()) return
          kinds.value = next
          if (opened.value !== null && !next.some((x) => x.prefabId === opened.value)) opened.value = null
        } catch (error) {
          if (isStale()) return
          if (kinds.value || !(error instanceof CallError) || error.kind !== 'timeout') throw error
          isOlder.value = true
        }
      }
      if (isOlder.value) await loadOlder(isStale)
    } catch (error) {
      if (!isStale()) problem.value = messageOf(error)
    }
    if (!isStale()) isLoading.value = false
  }

  async function loadOlder(isStale: () => boolean) {
    if (text.value.length < 2 && !range.value) {
      kinds.value = null
      found = []
      return
    }
    // Some Carbon versions turn the third part around and leave out what matches, so it is applied here.
    const part = range.value
    const entities = await searchEntities(session.link, MAX_OLDER, part ? `${part[1]} ${part[2]} ${part[3]}:${part[4]}` : text.value)
    if (isStale()) return
    const needle = part ? text.value.toLowerCase() : ''
    const next = new Map<number, EntityKind>()
    found = []
    for (const { netId, name, shortName, prefabId, position } of entities) {
      if (!name.toLowerCase().includes(needle) && !netId.includes(needle)) continue
      const kind = next.get(prefabId)
      if (kind) kind.count++
      else next.set(prefabId, { prefabId, name, shortName, type: '', count: 1 })
      found.push({ netId, prefabId, position, owner: '0' })
    }
    kinds.value = [...next.values()]
    if (opened.value !== null && !next.has(opened.value)) opened.value = null
  }

  async function loadPlaces() {
    const current = ++askedPlaces
    const wanted = openedKind.value ? [openedKind.value] : shown.value
    const ids = wanted.map((x) => x.prefabId)
    total.value = wanted.reduce((sum, x) => sum + x.count, 0)
    if (isOlder.value) {
      places.value = found.filter((x) => ids.includes(x.prefabId))
      return
    }
    // One kind is worth seeing a part of. A mix of kinds that isn't complete would only mislead.
    if (ids.length === 0 || (ids.length > 1 && total.value > MAX_PLACES)) {
      places.value = []
      return
    }
    try {
      const answer = await entityPlaces(session.link, filter, ids, MAX_PLACES)
      if (isGone || current !== askedPlaces) return
      places.value = answer.places
      total.value = answer.total
    } catch (error) {
      if (!isGone && current === askedPlaces) problem.value = messageOf(error)
    }
  }

  let typing: ReturnType<typeof setTimeout> | undefined
  onUnmounted(() => clearTimeout(typing))
  watch([shown, openedKind], (_, before) => {
    clearTimeout(typing)
    typing = setTimeout(loadPlaces, before[0]?.length ? 180 : 0)
  })

  let searching: ReturnType<typeof setTimeout> | undefined
  onUnmounted(() => clearTimeout(searching))
  // Right away, or it would close a kind that is opened together with clearing the search.
  watch(
    search,
    () => {
      opened.value = null
      if (isOlder.value) {
        clearTimeout(searching)
        searching = setTimeout(loadKinds, 400)
      }
    },
    { flush: 'sync' }
  )
  watch(range, (part) => {
    if (part && !isOlder.value) filter.area = { x: Number(part[1]), z: Number(part[3]), radius: Number(part[4]) }
    else if (!part && !isOlder.value) filter.area = undefined
  })
  watch(filter, () => {
    clearTimeout(searching)
    searching = setTimeout(loadKinds, 120)
  })
  void loadKinds()

  /** After it was killed. */
  function forget(netId: string) {
    const place = places.value.find((x) => x.netId === netId)
    if (!place) return
    found = found.filter((x) => x.netId !== netId)
    places.value = places.value.filter((x) => x.netId !== netId)
    kinds.value = kinds.value?.map((x) => (x.prefabId === place.prefabId ? { ...x, count: x.count - 1 } : x)).filter((x) => x.count > 0) ?? null
    // What was attached to it is gone too.
    if (!isOlder.value) void loadKinds()
  }

  /** The open entity is looked at more often than the rest, and can be moved by hand. */
  function update(netId: string, position: EntityPlace['position'], owner: string) {
    const place = places.value.find((x) => x.netId === netId)
    if (!place || (place.owner === owner && place.position.every((x, i) => Math.abs(x - position[i]) < 0.1))) return
    const next = { ...place, position, owner }
    found = found.map((x) => (x.netId === netId ? next : x))
    places.value = places.value.map((x) => (x === place ? next : x))
  }

  return { search, category, opened, openedKind, filter, isOlder, kinds, kindById, counts, shown, places, total, isLoading, problem, refresh: loadKinds, forget, update }
}

export type Entities = ReturnType<typeof useEntities>
