import { computed, onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import type { ServerConnection } from '../../server/types'
import { useRustFiles } from '../../rust-files/use-rust-files'
import type { MapScene } from './render/map-scene'
import type { LoadProgress } from './render/prop-loader'
import type { MapSettings } from './settings'
import { loadFixtures } from './world/entities'
import type { useWorld } from './world/use-world'

export type BundleStep = 'scan' | 'index' | 'scene' | 'ready'

const messageOf = (ex: unknown) => (ex instanceof Error ? ex.message : String(ex))

/** Puts the models of the picked Bundles folder on the map. */
export function useBundles(connection: () => ServerConnection, session: ReturnType<typeof useWorld>, scene: ShallowRef<MapScene | null>, settings: MapSettings) {
  const files = useRustFiles()
  const { client, library } = files
  const placing = ref<'scene' | 'ready'>('scene')
  const step = computed<BundleStep | null>(() => files.step.value ?? (library.value ? placing.value : null))
  const progress = shallowRef<LoadProgress | null>(null)
  /** Kinds of objects on the map that didn't load. */
  const missing = ref(0)
  const buildError = ref('')
  const error = computed(() => files.error.value || buildError.value)
  const problems = ref<string[]>([])
  let building = 0

  /** Takes the models off the map. */
  function clear() {
    building++
    scene.value?.clearAssets()
    progress.value = null
    problems.value = []
    buildError.value = ''
    placing.value = 'scene'
  }

  async function build() {
    const current = ++building
    const { value: target } = scene
    const { value: assets } = client
    const { value: info } = session.world
    const { value: data } = session.client
    if (!target || !assets || !info || !data || !library.value) return
    const isCurrent = () => current === building
    const server = connection()
    target.clearAssets()
    placing.value = 'scene'
    buildError.value = ''
    problems.value = []
    missing.value = 0
    const hasWholeMap = session.hasWholeMap.value
    const hasObjects = session.isAllowed('map_data')
    const isLackingEntities = hasObjects && !library.value.hasEntities
    const canAskEntities = session.isAllowed('entities_view')
    if (isLackingEntities && !canAskEntities) {
      problems.value = ['Recyclers, doors and other objects in monuments are missing. Your account needs the entities_view permission for them.']
    }
    try {
      await target.loadAssets(
        assets,
        info,
        async () => (!hasObjects ? null : hasWholeMap ? data.prefabs() : data.legacyPrefabs()),
        async () => (hasWholeMap && hasObjects ? data.resources() : null),
        async () => (hasWholeMap ? data.paths() : null),
        (value) => {
          if (!isCurrent()) return
          progress.value = value.label ? value : null
          missing.value = value.missing
        },
        (problem) => {
          if (isCurrent()) problems.value = [...problems.value, problem]
        },
        isLackingEntities && canAskEntities ? (placed) => loadFixtures(server, placed) : undefined
      )
      if (isCurrent()) placing.value = 'ready'
    } catch (ex) {
      if (!isCurrent()) return
      placing.value = 'ready'
      buildError.value = messageOf(ex)
    }
  }

  // Before the next folder's models: what is on the map came from workers that are gone.
  watch(client, clear, { flush: 'sync' })
  // The ground maps decide where grass grows and what covers rocks, so objects wait for them.
  watch(
    [library, session.step],
    () => {
      if (library.value && session.step.value === 'ready') build()
    },
    { immediate: true }
  )
  watch(session.world, (world) => {
    if (world) return
    building++
    progress.value = null
    problems.value = []
    placing.value = 'scene'
  })

  onScopeDispose(() => building++)

  return { files, step, progress, missing, error, problems }
}
