import { type InjectionKey, onScopeDispose, reactive, type ShallowRef, watch } from 'vue'
import type { Sound } from '../rust-files/catalog'
import type { AssetClient } from '../rust-files/client'

const KEPT = 40

/** Plays one sound at a time, for the whole explorer. */
export function usePlayer(client: ShallowRef<AssetClient | null>) {
  const audio = new Audio()
  const state = reactive({ path: '', isPlaying: false, isLoading: false, time: 0, problem: '' })
  const sounds = new Map<string, Promise<Sound>>()
  let url = ''
  /** Goes up with every sound asked for, so a slower one before it can't start. */
  let asked = 0
  let frame = 0

  function follow() {
    state.time = audio.currentTime
    frame = requestAnimationFrame(follow)
  }

  audio.onplay = () => {
    state.isPlaying = true
    cancelAnimationFrame(frame)
    follow()
  }
  audio.onpause = () => {
    state.isPlaying = false
    cancelAnimationFrame(frame)
  }
  audio.onended = () => (state.time = 0)

  function load(path: string): Promise<Sound> {
    let pending = sounds.get(path)
    if (!pending) {
      pending = (client.value?.sound(path) ?? Promise.resolve(null)).then((sound) => {
        if (!sound) throw new Error('The game’s files don’t have it')
        return sound
      })
      pending.catch(() => sounds.delete(path))
      sounds.set(path, pending)
      if (sounds.size > KEPT) sounds.delete(sounds.keys().next().value!)
    }
    return pending
  }

  async function play(path: string, from = 0) {
    const current = ++asked
    if (state.path !== path) {
      stop()
      asked = current
      Object.assign(state, { path, isLoading: true, problem: '' })
      try {
        const sound = await load(path)
        if (current !== asked) return
        URL.revokeObjectURL(url)
        url = URL.createObjectURL(new Blob([sound.bytes as Uint8Array<ArrayBuffer>], { type: sound.type }))
        audio.src = url
      } catch (ex) {
        if (current === asked) Object.assign(state, { path: '', isLoading: false, problem: `${path}|${ex instanceof Error ? ex.message : ex}` })
        return
      }
      state.isLoading = false
    }
    audio.currentTime = from
    await audio.play().catch((ex) => {
      // Stopped again before it began.
      if (!(ex instanceof DOMException && ex.name === 'AbortError')) state.problem = `${path}|The browser couldn’t play it.`
    })
  }

  function stop() {
    asked++
    audio.pause()
    Object.assign(state, { path: '', isLoading: false, time: 0 })
  }

  const toggle = (path: string) => (state.path === path && (state.isPlaying || state.isLoading) ? stop() : play(path))
  const problemOf = (path: string) => (state.problem.startsWith(`${path}|`) ? state.problem.slice(path.length + 1) : '')

  // Another folder can have other sounds at the same paths.
  watch(client, () => {
    stop()
    sounds.clear()
  })
  onScopeDispose(() => {
    stop()
    URL.revokeObjectURL(url)
  })
  return { state, load, play, stop, toggle, problemOf }
}

export type Player = ReturnType<typeof usePlayer>
export const playerKey: InjectionKey<Player> = Symbol('player')
