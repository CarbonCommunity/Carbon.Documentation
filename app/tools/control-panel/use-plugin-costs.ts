import { shallowReactive } from 'vue'
import { pluginDetails, type Plugin, type PluginDetails } from '../server/calls'
import { usePoll } from './panel'
import type { Session } from './session'

export interface PluginCost {
  uptime: number
  /** Part of the server's time that went into its hooks, from 0 to 1. */
  share: number
  time: number
  calls: number
  memory: number
  spikes: number
}

/** Of the time the server has. Above this a plugin is worth a look. */
export const MUCH_TIME = 0.05

export const percent = (share: number) => (share > 0 && share < 0.0001 ? '< 0.01%' : `${(share * 100).toFixed(share < 0.1 ? 2 : 1)}%`)

const keyOf = (plugin: Plugin) => `${plugin.file} ${plugin.version}`

function costOf({ uptime, memory, hooks }: PluginDetails): PluginCost {
  const sum = (key: 'time' | 'fires' | 'lagSpikes') => hooks.reduce((total, x) => total + x[key], 0)
  const time = sum('time')
  return { uptime, share: uptime > 0 ? time / (uptime * 1000) : 0, time, calls: sum('fires'), memory, spikes: sum('lagSpikes') }
}

/** What each loaded plugin takes, asked for again and again while the component is on screen. */
export function usePluginCosts(session: Session, interval: number) {
  const costs = shallowReactive(new Map<string, PluginCost>())
  /** The server doesn't answer about some, and every one of those would hold up the others. */
  const silent = new Set<string>()
  const loaded = () => session.data.plugins?.loaded ?? []

  usePoll(async () => {
    for (const plugin of loaded()) {
      const key = keyOf(plugin)
      if (silent.has(key) || session.link.state.value.status !== 'online') continue
      try {
        costs.set(key, costOf(await pluginDetails(session.link, plugin.name)))
      } catch {
        if (session.link.state.value.status === 'online' && loaded().some((x) => keyOf(x) === key)) silent.add(key)
      }
    }
  }, () => (session.data.plugins ? interval : 500))

  return (plugin: Plugin) => costs.get(keyOf(plugin))
}
