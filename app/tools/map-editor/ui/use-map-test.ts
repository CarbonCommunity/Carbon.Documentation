import { computed, onMounted, type Ref, ref, shallowRef } from 'vue'
import type { MapDocument } from '../model/document'
import { desktopApp, type MapTest } from '../model/desktop'
import type { MapKeeper } from '../model/keeper'

/** What goes on that takes a while. */
export interface TestWork {
  text: string
  /** From 0 to 1, null when it isn't known. */
  part: number | null
}

export interface MapTester {
  test: Readonly<Ref<MapTest | null>>
  /** How much of the map is written, from 0 to 1. Null when it isn't being sent. */
  sending: Ref<number | null>
  problem: Readonly<Ref<string>>
  work: Readonly<Ref<TestWork | null>>
  /** All of it in a few words. Null while there is nothing to tell. */
  status: Readonly<Ref<{ kind: 'busy' | 'ready' | 'playing' | 'problem'; text: string } | null>>
  /** Whether the map changed since the game got it. */
  isBehind: Readonly<Ref<boolean>>
  /** Starts the test, or puts the newest map in the game. */
  send: () => Promise<void>
  /** Takes the player to where the editor looks. */
  bring: () => void
}

/** Puts the open map in the game. Only the Windows app can, null elsewhere. */
export function useMapTest(document: Ref<MapDocument | null>, keeper: () => MapKeeper | null, aim: () => number[] | null): MapTester | null {
  const app = desktopApp()?.test
  if (!app) return null
  const test = shallowRef<MapTest | null>(null)
  const sending = ref<number | null>(null)
  const sendProblem = ref('')
  /** The map the game has, and whether it is still like that. */
  const sent = shallowRef<{ map: MapDocument; isSame: () => boolean } | null>(null)

  onMounted(() => app.onChange((next) => (test.value = next)))

  async function send() {
    const map = document.value
    const copy = keeper()
    if (!map || !copy || sending.value !== null || !test.value || !['off', 'on'].includes(test.value.step)) return
    sending.value = 0
    sendProblem.value = ''
    try {
      map.commit()
      const isSame = map.mark()
      await copy.sync(map)
      const { file } = await copy.save(null, (part) => (sending.value = part))
      // Once they play, they go on where they are.
      const at = test.value.isPlaying ? null : aim()
      const response = await fetch(`/test/map${at ? `?at=${at}` : ''}`, { method: 'PUT', body: file })
      if (!response.ok) throw new Error(await response.text())
      sent.value = { map, isSame }
    } catch (ex) {
      sendProblem.value = `The map couldn’t be sent. ${(ex as Error).message}`
    } finally {
      sending.value = null
    }
  }

  const isBehind = computed(() => !sent.value || sent.value.map !== document.value || !sent.value.isSame())
  const problem = computed(() => sendProblem.value || test.value?.problem || '')

  const work = computed<TestWork | null>(() => {
    if (sending.value !== null) return { text: 'Writing the map', part: sending.value }
    const { step, isInstalled, part } = test.value ?? {}
    if (step === 'moving') return { text: 'Moving Rust’s server to the app’s folder', part: part ?? null }
    if (step === 'loading') return { text: isInstalled ? 'Bringing the server up to date' : 'Downloading the server', part: part ?? null }
    if (step === 'carbon') return { text: 'Getting Carbon', part: null }
    if (step === 'starting') return { text: 'Starting the server', part: null }
    if (step === 'changing') return { text: 'Changing the map in the game', part: null }
    if (step === 'stopping') return { text: 'Stopping the server', part: null }
    return null
  })

  const status = computed(() => {
    if (work.value) return { kind: 'busy' as const, text: `${work.value.text}${work.value.part === null ? '' : ` ${Math.floor(work.value.part * 100)}%`}` }
    if (problem.value) return { kind: 'problem' as const, text: 'Test server: problem' }
    if (test.value?.step !== 'on') return null
    const { isPlaying, memory } = test.value
    const text = [isPlaying ? 'In the game' : 'Test server ready', isBehind.value ? 'older map' : 'newest map', ...(memory ? [`${(memory / 1000).toFixed(1)} GB`] : [])].join(', ')
    return { kind: isPlaying ? 'playing' as const : 'ready' as const, text }
  })

  return {
    test, sending, problem, send, work, status, isBehind,
    bring: () => {
      const at = aim()
      if (at) app.bring(at)
    },
  }
}
