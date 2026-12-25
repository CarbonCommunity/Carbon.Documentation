import { computed, type Ref } from 'vue'
import type { Plugin } from '../../../server/calls'
import { bytes, duration, number, plural } from '../../format'
import type { Panel } from '../../panel'
import { isError } from '../../session'
import { MUCH_TIME, percent, type PluginCost } from '../../use-plugin-costs'
import { nextForcedWipe } from '../../wipe'

export interface Matter {
  id: string
  level: 'bad' | 'warn' | 'info'
  title: string
  text?: string
  /** The section with more about it. */
  to?: { label: string; section: string; detail?: string }
}

const HOUR = 3_600_000
/** Below these, players notice. */
const SLOW_FPS = 30
const VERY_SLOW_FPS = 15
/** How many of the last answers the frame rate is taken from, so that one hiccup is no alarm. */
const FPS_SAMPLES = 6
/** Rust kicks at 100 unless the server changed that. */
const MANY_VIOLATIONS = 20
const MAX_ERRORS = 3
const MAX_PLUGINS = 4
const ORDER = { bad: 0, warn: 1, info: 2 }

/** What the owner should know about right now, the worst first. */
export function useAttention({ session, can }: Panel, now: Ref<number>, costOf: (plugin: Plugin) => PluginCost | undefined) {
  /** The console can have thousands of lines, so they aren't gone through every second. */
  const minute = computed(() => Math.floor(now.value / 60_000))

  /** The errors of the last hour, the same ones together. */
  const errors = computed(() => {
    const since = (minute.value * 60_000 - HOUR) / 1000
    const found = new Map<string, number>()
    const lines = session.logs.value
    for (let i = lines.length - 1; i >= 0 && !lines[i].isRestart; i--) {
      if (lines[i].time < since || !isError(lines[i])) continue
      const text = lines[i].message.trim().split('\n')[0]
      found.set(text, (found.get(text) ?? 0) + 1)
    }
    return [...found].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count)
  })

  const matters = computed(() => {
    const list: Matter[] = []
    const { info, plugins, players } = session.data
    if (!info || session.isBooting) return list

    const recent = session.samples.slice(-FPS_SAMPLES).map((x) => x.framerate)
    const fps = recent.reduce((sum, x) => sum + x, 0) / recent.length
    if (fps < SLOW_FPS) {
      list.push({ id: 'fps', level: fps < VERY_SLOW_FPS ? 'bad' : 'warn', title: `The server runs at ${number(fps)} FPS`, text: 'Players feel lag. The profiler shows what takes the time.', to: can('profiler_view') ? { label: 'Profiler', section: 'profiler' } : undefined })
    }

    const failed = plugins?.failed ?? []
    for (const { file, errors } of failed.slice(0, MAX_PLUGINS)) {
      list.push({ id: `failed ${file}`, level: 'bad', title: `${file} didn’t compile`, text: errors[0] && `Line ${errors[0].line}: ${errors[0].message}`, to: { label: 'Plugins', section: 'plugins' } })
    }
    if (failed.length > MAX_PLUGINS) list.push({ id: 'failed', level: 'bad', title: `${plural(failed.length - MAX_PLUGINS, 'more plugin')} didn’t compile`, to: { label: 'Plugins', section: 'plugins' } })

    for (const plugin of plugins?.loaded ?? []) {
      const cost = costOf(plugin)
      if (cost && cost.share > MUCH_TIME) list.push({ id: `cost ${plugin.file}`, level: 'warn', title: `${plugin.name} takes ${percent(cost.share)} of the server’s time`, text: `${bytes(Math.max(0, cost.memory))} of memory made since it was loaded`, to: { label: 'Look', section: 'plugins', detail: plugin.name } })
    }

    for (const player of players?.online ?? []) {
      if (player.violationLevel >= MANY_VIOLATIONS) list.push({ id: `violations ${player.steamId}`, level: 'warn', title: `${player.name || player.steamId} has ${number(player.violationLevel)} violations`, text: 'From Rust’s own cheat checks. Lag can cause them too.', to: { label: 'Look', section: 'players', detail: player.steamId } })
    }

    for (const { text, count } of errors.value.slice(0, MAX_ERRORS)) {
      list.push({ id: `error ${text}`, level: 'warn', title: count > 1 ? `The same error ${number(count)} times in the last hour` : 'An error in the last hour', text, to: { label: 'Console', section: 'console', detail: 'errors' } })
    }
    if (errors.value.length > MAX_ERRORS) list.push({ id: 'errors', level: 'warn', title: `${plural(errors.value.length - MAX_ERRORS, 'other error')} in the last hour`, to: { label: 'Console', section: 'console', detail: 'errors' } })

    if (info.queued > 0) list.push({ id: 'queue', level: 'info', title: `${plural(info.queued, 'player')} in the queue`, text: info.players >= info.maxPlayers ? 'The server is full.' : undefined })
    const wipe = nextForcedWipe(now.value) - now.value
    if (wipe < 24 * HOUR) list.push({ id: 'wipe', level: 'info', title: `Rust’s monthly wipe is in ${duration(wipe / 1000)}`, text: 'The server needs the update before players can join again.' })

    return list.sort((a, b) => ORDER[a.level] - ORDER[b.level])
  })

  /** What was looked at when there is nothing to say. */
  const checked = computed(() => {
    const { plugins } = session.data
    return [
      `The server runs at ${number(session.data.info?.framerate ?? 0)} FPS`,
      plugins && (plugins.loaded.length ? `${plural(plugins.loaded.length, 'plugin')} loaded, none failed` : 'No plugin failed'),
      can('console_view') && 'No errors in the last hour',
    ].filter((x) => typeof x === 'string')
  })

  return { matters, checked }
}
