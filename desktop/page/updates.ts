import { shallowRef } from 'vue'
import type { AppUpdate } from '@/tools/map-editor/model/desktop'
import { desktop } from './tool'

/** Null until the app says something, and for good in one that isn't a release. */
export const update = shallowRef<AppUpdate | null>(null)
/** The card with everything about it, see UpdateNotice.vue. */
export const isUpdateOpen = shallowRef(false)

/** The app restarts by itself in a moment, unless somebody says no. */
export const isCounting = (x: AppUpdate | null) => x?.state === 'ready' && !x.hasFailed && !x.isPostponed && !x.work.isInUse && !x.work.waits

export function watchUpdates() {
  desktop.onUpdate((next) => {
    const last = update.value
    update.value = next
    if (!next) return
    // With automatic updates nobody has to hear about one while they work: it is put in place when the app closes.
    const isReady = next.state === 'ready' && last?.state !== 'ready' && (!next.isAutomatic || next.hasFailed)
    const isBlocked = next.state === 'blocked' && last?.state !== 'blocked'
    const isProblem = next.state === 'ready' && !!next.problem && next.problem !== last?.problem
    if (isReady || isBlocked || isProblem) isUpdateOpen.value = true
  })
  addEventListener('online', () => desktop.checkForUpdate(false))
}
