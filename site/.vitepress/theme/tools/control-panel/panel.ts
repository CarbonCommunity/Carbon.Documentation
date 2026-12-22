import { inject, onMounted, onUnmounted, provide, ref, type ComputedRef, type InjectionKey } from 'vue'
import type { Permission } from '../server/calls'
import type { ServerEntry } from '../server/servers'
import { go, place, slugOf } from './route'
import { useServers } from '../server/servers'
import type { Session } from './session'

export interface Panel {
  entry: ServerEntry
  session: Session
  can(permission: Permission): boolean
  /** What is picked in the current section: a player, a plugin, an entity. */
  detail: ComputedRef<string>
  open(section: string, detail?: string): void
  /** Picks something in the current section. */
  pick(detail: string): void
}

const KEY: InjectionKey<Panel> = Symbol('panel')

export function providePanel(entry: ServerEntry, session: Session, detail: ComputedRef<string>) {
  const slug = () => slugOf(entry, useServers().list)
  let isGone = false
  onUnmounted(() => (isGone = true))
  provide(KEY, {
    entry,
    session,
    detail,
    can: (permission) => session.can(permission),
    open: (section, detail = '') => go([slug(), section, detail]),
    // Often called when an answer arrives, and by then another server can be open.
    pick: (detail) => void (isGone || go([slug(), place.section, detail], true)),
  })
}

export const usePanel = () => inject(KEY)!

/** Runs again and again while the component is on screen and the tab is in front. One run at a time. */
export function usePoll(run: () => Promise<unknown> | void, interval: number | (() => number)) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let isGone = false
  let isRunning = false

  async function next() {
    if (isRunning) return
    isRunning = true
    clearTimeout(timer)
    if (!document.hidden) {
      try {
        await run()
      } catch {
        // The connection shows its own state. The next round tries again.
      }
    }
    isRunning = false
    if (!isGone) timer = setTimeout(next, typeof interval === 'function' ? interval() : interval)
  }
  const onVisible = () => void (document.hidden || next())

  onMounted(() => {
    void next()
    document.addEventListener('visibilitychange', onVisible)
  })
  onUnmounted(() => {
    isGone = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
  })
}

/** The current time, for things that count. */
export function useNow(interval = 1000) {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval>
  onMounted(() => (timer = setInterval(() => (now.value = Date.now()), interval)))
  onUnmounted(() => clearInterval(timer))
  return now
}
