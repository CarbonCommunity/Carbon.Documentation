import { onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import type { MapScene } from '../render/map-scene'
import type { LoadProgress } from '../render/prop-loader'
import type { MapSettings } from '../settings'
import type { useWorld } from '../world/use-world'
import type { AssetClient } from './client'
import { folderFromFileList, forgetFolder, pickWithDirectoryPicker, rememberedFolder, validate, type PickedFolder, type RememberedFolder } from './folder'
import type { LibraryInfo } from './library'

export type BundleStep = 'scan' | 'index' | 'scene' | 'ready'

const messageOf = (ex: unknown) => (ex instanceof Error ? ex.message : String(ex))

/** The Rust client's Bundles folder: picking it, reading it in workers and putting its models on the map. */
export function useBundles(session: ReturnType<typeof useWorld>, scene: ShallowRef<MapScene | null>, settings: MapSettings) {
  const folder = ref('')
  const step = ref<BundleStep | null>(null)
  const found = ref(0)
  const indexed = ref(0)
  const library = shallowRef<LibraryInfo | null>(null)
  const progress = shallowRef<LoadProgress | null>(null)
  /** Kinds of objects on the map that didn't load. */
  const missing = ref(0)
  const error = ref('')
  const problems = ref<string[]>([])
  const remembered = shallowRef<RememberedFolder | null>(null)

  const client = shallowRef<AssetClient | null>(null)
  /** Goes up whenever a folder is opened or closed, so a slower one before it can't win. */
  let opening = 0
  let openName = ''
  let building = 0
  let isGone = false

  const onScan = (count: number, name: string) => {
    if (count === 0) begin(name)
    found.value = count
  }

  function begin(name: string) {
    step.value = 'scan'
    folder.value = name
    found.value = 0
    indexed.value = 0
    error.value = ''
  }

  function fail(ex: unknown) {
    step.value = library.value ? 'ready' : null
    folder.value = openName
    error.value = messageOf(ex)
  }

  async function open(picked: PickedFolder) {
    const problem = validate(picked)
    if (problem) return fail(problem)
    close()
    const current = ++opening
    begin(picked.name)
    found.value = picked.files.length
    step.value = 'index'
    const { AssetClient } = await import('./client')
    if (isGone || current !== opening) return
    const opened = new AssetClient()
    client.value = opened
    try {
      const info = await opened.open(picked.files, (done, total) => {
        indexed.value = done
        found.value = total
      })
      if (current !== opening) return
      library.value = info
      openName = picked.name
      remembered.value = null
      step.value = 'scene'
    } catch (ex) {
      if (current !== opening) return
      close()
      fail(ex)
    }
  }

  async function pick() {
    try {
      await open(await pickWithDirectoryPicker(onScan))
    } catch (ex) {
      if (!(ex instanceof DOMException && ex.name === 'AbortError')) fail(ex)
    }
  }

  const pickFromInput = (files: FileList) => open(folderFromFileList(files))

  async function reopen() {
    const picked = await remembered.value?.open(onScan)
    if (isGone) return
    if (picked) await open(picked)
    else fail('The browser wasn’t allowed to read the folder.')
  }

  /** Takes the models off the map and stops the workers. */
  function close() {
    opening++
    building++
    scene.value?.clearAssets()
    client.value?.dispose()
    client.value = null
    library.value = null
    progress.value = null
    problems.value = []
    folder.value = openName = ''
    error.value = ''
    step.value = null
  }

  async function forget() {
    close()
    remembered.value = null
    await forgetFolder()
  }

  async function build() {
    const current = ++building
    const { value: target } = scene
    const { value: assets } = client
    const { value: info } = session.world
    const { value: data } = session.client
    if (!target || !assets || !info || !data || !library.value) return
    const isCurrent = () => current === building
    target.clearAssets()
    step.value = 'scene'
    problems.value = []
    missing.value = 0
    const hasPlugin = session.hasPlugin.value
    const hasObjects = session.isAllowed('map_data')
    try {
      await target.loadAssets(
        assets,
        info,
        async () => (!hasObjects ? null : hasPlugin ? data.prefabs() : data.legacyPrefabs()),
        async () => (hasPlugin && hasObjects ? data.resources() : null),
        async () => (hasPlugin ? data.paths() : null),
        (value) => {
          if (!isCurrent()) return
          progress.value = value.label ? value : null
          missing.value = value.missing
        },
        (problem) => {
          if (isCurrent()) problems.value = [...problems.value, problem]
        }
      )
      if (isCurrent()) step.value = 'ready'
    } catch (ex) {
      if (isCurrent()) fail(ex)
    }
  }

  // The ground maps decide where grass grows and what covers rocks, so objects wait for them.
  watch([library, session.step, () => settings.textureSize], () => {
    if (library.value && session.step.value === 'ready') build()
  })
  watch(session.world, (world) => {
    if (world) return
    building++
    progress.value = null
    problems.value = []
    if (library.value) step.value = 'scene'
  })

  rememberedFolder().then((value) => {
    if (isGone || library.value || step.value) return
    remembered.value = value
    if (value?.granted) reopen()
  })

  onScopeDispose(() => {
    isGone = true
    opening++
    building++
    client.value?.dispose()
  })

  return { folder, step, found, indexed, library, progress, missing, error, problems, remembered, pick, pickFromInput, reopen, forget }
}
