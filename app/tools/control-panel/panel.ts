import { inject, onMounted, onUnmounted, provide, type ComputedRef, type InjectionKey } from 'vue'
import type { Permission } from '../server/calls'
import type { ServerEntry } from '../server/servers'
import { go, hashOf, place, slugOf } from './route'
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

/** Where details lie over the list, as in SidePanel. */
const covered = matchMedia('(max-width: 1099px)')
/** Sections whose details open in a window. In the others something is always picked. */
const WITH_WINDOW = ['players', 'teams', 'clans', 'plugins', 'ugc']
/** The details that got a step of their own in the history. */
let step = ''

/** On a small screen the way back closes the details, as it does in an app, instead of leaving the section. */
function pickIn(slug: string, detail: string) {
  const { section, detail: before } = place
  const isOwnStep = !!before && step === hashOf(slug, section, before)
  if (!detail && isOwnStep) {
    step = ''
    history.back()
    return
  }
  const isNewStep = !!detail && !before && covered.matches && WITH_WINDOW.includes(section)
  if (isNewStep || isOwnStep) step = hashOf(slug, section, detail)
  go([slug, section, detail], !isNewStep)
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
    pick: (detail) => void (isGone || pickIn(slug(), detail)),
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
