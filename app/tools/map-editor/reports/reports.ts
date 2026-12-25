import { computed, effectScope, shallowRef, watch } from 'vue'
import { finishMapReport, type MapReport, mapReports, PERMISSIONS, readMapReport, readPermissions } from '../../server/calls'
import { prefabId } from '../../server/protocol'
import { type ServerEntry, stateOf, useServers } from '../../server/servers'
import type { Pose } from '../../control-panel/map3d/render/navigation'
import type { MapDocument } from '../model/document'
import type { MapObject } from '../model/objects'

const KEY = 'map-editor-reports'
/** The map file and the server round places a little differently (m). */
const SAME_PLACE = 0.2
/** Moved this far since, it's still the one (m). */
const MOVED = 10
/** How far away what they looked at is taken to be when that was the sky (m). */
const AHEAD = 20
const NEAREST = 2

/**
 * What players report with /mapreport on one of the servers of the Control Panel. New ones arrive by themselves.
 * WebControlPanel.Rpc.MapReports.cs in the Carbon repository is the other end.
 */
export class MapReports {
  readonly entry = shallowRef<ServerEntry | null>(null)
  /** The newest first. Null until the server sent them. */
  readonly list = shallowRef<MapReport[] | null>(null)
  readonly problem = shallowRef('')
  readonly state = computed(() => (this.entry.value ? stateOf(this.entry.value) : { status: 'idle' as const }))
  readonly open = computed(() => this.list.value?.filter((x) => !x.isDone) ?? [])
  readonly done = computed(() => (this.list.value?.filter((x) => x.isDone) ?? []).sort((a, b) => b.doneTime - a.doneTime))
  onNew: (report: MapReport) => void = () => {}

  private readonly scope = effectScope(true)
  private stops: (() => void)[] = []
  /** The Control Panel may have opened the connection before, and then it stays. */
  private isOurs = false

  constructor() {
    this.scope.run(() => watch(() => this.state.value.status, (status) => status === 'online' && void this.load()))
  }

  /** Goes on with the server from last time. */
  resume() {
    if (this.entry.value) return
    let address: string | null = null
    try {
      address = localStorage.getItem(KEY)
    } catch {
      // Private windows can refuse storage. Then it gets picked each time.
    }
    const entry = address && useServers().list.find((x) => !x.isDemo && x.saved.Bridge && x.saved.Address === address)
    if (entry) this.connect(entry)
  }

  connect(entry: ServerEntry) {
    this.leave()
    this.isOurs = !entry.connection
    useServers().connect(entry)
    this.entry.value = entry
    this.keep(entry.saved.Address)
    const link = entry.connection!
    this.stops = [
      link.on('MapReport', (r) => this.take(readMapReport(r))),
      // The owner changed what this account may do.
      link.on('AccountPermissions', (r, isNews) => {
        if (isNews && readPermissions(r).map_reports !== !!this.list.value) void this.load()
      }),
    ]
    if (this.state.value.status === 'online') void this.load()
  }

  /** Back to picking a server. */
  disconnect() {
    this.leave()
    this.keep('')
  }

  dispose() {
    this.leave()
    this.scope.stop()
  }

  finish(report: MapReport, isDone: boolean) {
    const link = this.entry.value?.connection
    if (link && this.state.value.status === 'online') finishMapReport(link, report.id, isDone)
  }

  private leave() {
    for (const stop of this.stops) stop()
    this.stops = []
    if (this.isOurs && this.entry.value) useServers().disconnect(this.entry.value)
    this.isOurs = false
    this.entry.value = this.list.value = null
    this.problem.value = ''
  }

  private keep(address: string) {
    try {
      if (address) localStorage.setItem(KEY, address)
      else localStorage.removeItem(KEY)
    } catch {
      // It lasts until the page closes then.
    }
  }

  private async load() {
    const link = this.entry.value?.connection
    if (!link) return
    const isHere = () => this.entry.value?.connection === link
    this.problem.value = ''
    try {
      let isKnown = false
      const rights = await link.call('AccountPermissions', (r) => {
        isKnown = r.remaining > PERMISSIONS.indexOf('map_reports')
        return readPermissions(r)
      })
      if (!isHere()) return
      if (!rights.map_reports) {
        this.list.value = null
        this.problem.value = isKnown ? 'You may not see the reports of this server. Its owner can allow it in the Control Panel, under Accounts.' : 'The Carbon on this server is too old for reports. Update it.'
        return
      }
      const list = await mapReports(link)
      if (isHere()) this.list.value = list.sort((a, b) => b.time - a.time)
    } catch (ex) {
      if (isHere() && this.state.value.status === 'online') this.problem.value = (ex as Error).message
    }
  }

  private take(report: MapReport) {
    if (!this.list.value) return
    const isNew = !this.list.value.some((x) => x.id === report.id)
    this.list.value = isNew ? [report, ...this.list.value] : this.list.value.map((x) => (x.id === report.id ? report : x))
    if (isNew) this.onNew(report)
  }
}

/** What they looked at, also when it was moved a little since. */
export function findReported({ prefab, object: place }: MapReport, document: MapDocument): MapObject | null {
  if (!prefab || !place) return null
  const id = prefabId(prefab)
  let found: MapObject | null = null
  let least = MOVED
  for (const x of document.objects.values()) {
    if (x.prefab !== id) continue
    const away = Math.hypot(x.position[0] - place[0], x.position[1] - place[1], x.position[2] - place[2])
    if (away >= least) continue
    found = x
    least = away
    if (away < SAME_PLACE) break
  }
  return found
}

/** The view they had. The camera turns around what they looked at. */
export function poseOf({ eyes, direction, point }: MapReport): Pose {
  const far = Math.max(NEAREST, point ? Math.hypot(point[0] - eyes[0], point[1] - eyes[1], point[2] - eyes[2]) : AHEAD)
  const [x, y, z] = eyes.map((value, i) => value + direction[i] * far)
  return { position: [eyes[0], eyes[1], -eyes[2]], target: [x, y, -z] }
}
