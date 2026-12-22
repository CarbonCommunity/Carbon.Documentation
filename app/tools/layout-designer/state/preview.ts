import { computed, ref, shallowRef, watch } from 'vue'
import { accountPermissions, addUi, destroyUi, players as readPlayers, type AccountPermissions, type Player } from '../../server/calls'
import { isOnline, nameOf, useServers, type ServerEntry } from '../../server/servers'
import type { ServerLink } from '../../server/types'
import { generateAddUiJson } from '../model/codegen'
import { chunkAddUiJson, diffPreview } from '../model/previewDiff'
import { CLIENT_PANELS, type CuiElement } from '../model/types'
import { watchQuiet } from './browser'
import { canvas, currentLayoutId, dataSources, elements } from './document'
import { logAddUi, logDestroyUi, logError, logInfo } from './log'

// Draws the open layout on a player's screen and keeps it up to date while it is edited.

/** Everything hangs under this one element, so taking it away clears the screen. */
const ROOT = 'layoutdesigner.preview'

const servers = useServers()
const targetKey = ref<number | null>(null)

export const isPreviewing = ref(false)
export const playerId = ref('')
export const playerList = shallowRef<Player[]>([])
export const playersError = ref('')
export const isLoadingPlayers = ref(false)
export const permissions = shallowRef<AccountPermissions | null>(null)

/** RCON can't draw. The demo server takes the calls and draws nothing, which is enough to see how it works. */
export const targets = computed(() => servers.list.filter((x) => isOnline(x) && x.connection!.kind !== 'rcon'))
export const target = computed<ServerEntry | null>(() => targets.value.find((x) => x.key === targetKey.value) ?? null)
export const savedServers = computed(() => servers.list.filter((x) => x.saved.Bridge || x.isDemo))
export const connect = (entry: ServerEntry) => servers.connect(entry)

// ---------- What is on the player's screen ----------

const nothing = () => ({ names: new Set<string>(), parents: new Map<string, string>(), content: new Map<string, string>(), images: new Map<string, string>() })
let sent = nothing()
let sentLayout: string | null = null
let sentTo: { connection: ServerLink; playerId: string } | null = null

function remove(name: string) {
  if (!sentTo) return
  try {
    destroyUi(sentTo.connection, sentTo.playerId, name)
    logDestroyUi(name)
  } catch {
    // The connection is gone, and so is the way to clear that screen.
  }
}

function clearScreen() {
  remove(ROOT)
  sent = nothing()
}

function tree(): CuiElement[] {
  const layer = CLIENT_PANELS.find((x) => x.id === canvas.rootLayer) ?? CLIENT_PANELS[0]
  const root: CuiElement = {
    name: ROOT,
    parent: layer.oxide,
    components: [
      { type: 'UnityEngine.UI.Image', color: '0 0 0 0' },
      { type: 'RectTransform', anchormin: '0 0', anchormax: '1 1', offsetmin: '0 0', offsetmax: '0 0' },
    ],
  }
  return [root, ...generateAddUiJson(elements.value, canvas.rootLayer, { rootParent: ROOT, dataSources: dataSources.value, rootName: canvas.rootName })]
}

function push() {
  if (!sentTo) return
  // Two layouts can share names, so another layout starts from an empty screen.
  if (currentLayoutId.value !== sentLayout) {
    clearScreen()
    sentLayout = currentLayoutId.value
  }
  const all = tree()
  const { payload, destroys, liveNames, content, imageSource } = diffPreview(all, sent.names, sent.parents, sent.content, sent.images)
  destroys.forEach(remove)
  try {
    for (const json of chunkAddUiJson(payload)) addUi(sentTo.connection, sentTo.playerId, json)
  } catch (error) {
    logError(`The layout wasn’t sent. ${(error as Error).message}`)
    return
  }
  if (payload.length) logAddUi(payload)
  for (const name of sent.names) if (!liveNames.has(name)) remove(name)
  sent = { names: liveNames, parents: new Map(all.map((x) => [x.name, x.parent])), content, images: imageSource }
}

// ---------- Starting and stopping ----------

let stopWatching: (() => void) | null = null

export function startPreview() {
  const entry = target.value
  if (!entry?.connection || !playerId.value) return
  stopPreview()
  sentTo = { connection: entry.connection, playerId: playerId.value }
  isPreviewing.value = true
  logInfo(`Showing the layout to ${playerList.value.find((x) => x.steamId === playerId.value)?.name ?? playerId.value} on ${nameOf(entry)}`)
  clearScreen()
  sentLayout = currentLayoutId.value
  push()
  stopWatching = watchQuiet([elements, dataSources, canvas], push, 200)
}

export function stopPreview() {
  if (!isPreviewing.value) return
  stopWatching?.()
  stopWatching = null
  clearScreen()
  sentTo = null
  isPreviewing.value = false
}

export async function loadPlayers() {
  const connection = target.value?.connection
  if (!connection) return
  isLoadingPlayers.value = true
  playersError.value = ''
  permissions.value = null
  try {
    permissions.value = await accountPermissions(connection)
    const { online, sleeping } = await readPlayers(connection)
    playerList.value = [...online, ...sleeping]
    if (!playerList.value.some((x) => x.steamId === playerId.value)) playerId.value = playerList.value[0]?.steamId ?? ''
  } catch (error) {
    playerList.value = []
    playersError.value = (error as Error).message
  } finally {
    isLoadingPlayers.value = false
  }
}

export function selectTarget(entry: ServerEntry | null) {
  stopPreview()
  targetKey.value = entry?.key ?? null
  playerList.value = []
  playerId.value = ''
  void loadPlayers()
}

export function selectPlayer(id: string) {
  const wasPreviewing = isPreviewing.value
  stopPreview()
  playerId.value = id
  if (wasPreviewing) startPreview()
}

watch(target, (entry, old) => {
  if (old && !entry && isPreviewing.value) {
    logError('The connection to the server was lost, so the preview stopped.')
    stopPreview()
  }
})
window.addEventListener('pagehide', stopPreview)
