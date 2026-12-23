import { computed, onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import type { ServerConnection } from '../../../server/types'
import type { MapScene } from '../render/map-scene'
import type { MapSettings } from '../settings'
import { MapDataClient, type MapWorldInfo, NoAnswerError, PROTOCOL_VERSION, TerrainMapKind } from './map-data'
import { skyAt } from './places'

/** What the account may ask for. Anything not listed counts as allowed. */
export type MapPermissions = Partial<Record<'map_view' | 'map_terrain' | 'map_data' | 'entities_view', boolean>>

export type WorldStep = 'world' | 'heights' | 'ground' | 'ready'

const TIME_INTERVAL = 20_000

/** Loads the server's terrain into the scene, and keeps the sky at the server's time. */
export function useWorld(connection: () => ServerConnection, permissions: () => MapPermissions | undefined, scene: ShallowRef<MapScene | null>, settings: MapSettings) {
  const world = shallowRef<MapWorldInfo | null>(null)
  const client = shallowRef<MapDataClient | null>(null)
  const step = ref<WorldStep>('world')
  const error = ref('')
  /** The server has all map calls. Older Carbon versions without the WebPanelMap plugin only have two. */
  const hasWholeMap = ref(true)
  const isOutdated = ref(false)
  const serverHour = ref<number | null>(null)

  const isAllowed = (name: keyof MapPermissions) => permissions()?.[name] !== false
  const isOnline = computed(() => connection().state.value.status === 'online')
  const hour = computed(() => (settings.followServerTime && serverHour.value !== null ? serverHour.value : settings.hour))

  let run = 0

  async function load() {
    const current = ++run
    const target = scene.value
    if (!target) return
    const isStale = () => current !== run

    client.value?.dispose()
    const data = new MapDataClient(connection())
    client.value = data
    world.value = null
    serverHour.value = null
    error.value = ''
    hasWholeMap.value = true
    isOutdated.value = false
    step.value = 'world'

    try {
      const answer = isAllowed('map_view') ? await data.worldInfo().catch(allowSilence) : null
      if (isStale()) return
      step.value = 'heights'
      hasWholeMap.value = answer !== null
      isOutdated.value = answer !== null && answer.protocol !== PROTOCOL_VERSION

      const { info, height } = answer ? { info: answer, height: await data.terrainMap(TerrainMapKind.Height) } : await data.legacyTerrain()
      const { TerrainField } = await import('../render/terrain-field')
      if (isStale()) return
      if (!height) throw new Error('The server has no terrain to show.')
      const field = new TerrainField(info, height)
      target.setWorld(info, field)
      world.value = info
      serverHour.value = info.time?.hour ?? null
      applySky()

      step.value = 'ground'
      if (answer) {
        const kinds = [TerrainMapKind.Splat, TerrainMapKind.Biome, TerrainMapKind.Water, TerrainMapKind.Alpha, TerrainMapKind.Topology]
        const [splat, biome, water, alpha, topology] = await Promise.all(kinds.map((kind) => data.terrainMap(kind).catch(allowSilence)))
        if (isStale()) return
        if (biome) field.setBiome(biome)
        if (splat) field.setSplat(splat)
        if (water) field.setWater(water)
        if (alpha) field.setAlpha(alpha)
        if (topology) field.setTopology(topology)
        target.refreshTerrainMaps(info)
      } else if (isAllowed('map_view')) {
        const monuments = await data.legacyMonuments(info).catch(() => [])
        if (isStale()) return
        target.setMonuments(monuments)
        world.value = { ...info, monuments }
      }
      step.value = 'ready'
    } catch (ex) {
      if (!isStale()) error.value = ex instanceof Error ? ex.message : String(ex)
    }
  }

  function allowSilence(ex: unknown) {
    if (ex instanceof NoAnswerError) return null
    throw ex
  }

  function applySky() {
    if (!scene.value || (settings.followServerTime && serverHour.value !== null)) return
    const { sun, moon } = skyAt(settings.hour)
    scene.value.setTime(sun, moon, settings.hour)
  }

  async function followTime() {
    const data = client.value
    if (!data || !world.value || !hasWholeMap.value || !settings.followServerTime || !isOnline.value || document.hidden) return
    const time = await data.time().catch(() => null)
    if (!time || data !== client.value || !settings.followServerTime) return
    serverHour.value = time.hour
    scene.value?.setTime(time.sunDirection, time.moonDirection, time.hour)
  }

  /** After a reconnect the map stays, unless it wasn't complete yet or the server now runs another one. */
  async function resume() {
    const shown = world.value
    if (!shown || !client.value || error.value || step.value !== 'ready') return load()
    if (!hasWholeMap.value) return
    const now = await client.value.worldInfo().catch(() => null)
    if (now && (now.size !== shown.size || now.seed !== shown.seed || now.worldName !== shown.worldName)) load()
    else followTime()
  }

  watch(
    [connection, scene, isOnline],
    ([server, target, online], [oldServer, oldTarget]) => {
      if (server !== oldServer || target !== oldTarget) {
        run++
        world.value = null
        step.value = 'world'
        error.value = ''
        client.value?.dispose()
        client.value = null
        if (online && isAllowed('map_terrain')) load()
      } else if (online && isAllowed('map_terrain')) resume()
    },
    { immediate: true }
  )
  watch(
    () => isAllowed('map_terrain') && isAllowed('map_view'),
    (allowed) => {
      if (allowed && isOnline.value && !world.value) load()
    }
  )
  watch([() => settings.followServerTime, () => settings.hour], () => {
    applySky()
    followTime()
  })

  const timer = setInterval(followTime, TIME_INTERVAL)
  onScopeDispose(() => {
    run++
    clearInterval(timer)
    client.value?.dispose()
  })

  return { world, client, step, error, hasWholeMap, isOutdated, isOnline, isAllowed, serverHour, hour, load }
}
