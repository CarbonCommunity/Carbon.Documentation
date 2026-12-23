import { onScopeDispose, watch } from 'vue'
import type { AssetClient } from '../rust-files/client'
import type { EffectSound } from '../rust-files/effect'
import { playback } from './look'

const around = (value: number, by: number) => value * (1 + (Math.random() * 2 - 1) * by)
const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds))
/** Browsers only let a page make a sound after a click. */
const PATIENCE = 200

/** The sounds that come with an effect, all of them at the same time. */
export function useEffectSounds(client: AssetClient) {
  let context: AudioContext | null = null
  let volume: GainNode | null = null
  const buffers = new Map<string, Promise<AudioBuffer | null>>()
  let playing: AudioBufferSourceNode[] = []
  /** Goes up with every start and stop, so what was still loading doesn't come in later. */
  let asked = 0

  function open() {
    if (!context) {
      context = new AudioContext()
      volume = context.createGain()
      volume.connect(context.destination)
      volume.gain.value = playback.isMuted ? 0 : 1
    }
    return context
  }

  function load(key: string) {
    let pending = buffers.get(key)
    if (!pending) {
      pending = client.soundOf(key).then(
        (sound) => (sound ? open().decodeAudioData(sound.bytes.slice().buffer as ArrayBuffer) : null)
      ).catch(() => null)
      buffers.set(key, pending)
    }
    return pending
  }

  /** So they are there when they are needed. */
  const prepare = (sounds: EffectSound[]) => Promise.all(sounds.flatMap((x) => x.clips.map((clip) => load(clip.key))))

  /** Resolves when the last one has ended or they were stopped. */
  async function start(sounds: EffectSound[]): Promise<void> {
    stop()
    const current = asked
    const from = open()
    if (from.state !== 'running') {
      await Promise.race([from.resume(), wait(PATIENCE)])
    }
    if (current !== asked || from.state !== 'running') return
    const began = from.currentTime
    await Promise.all(
      sounds.map(async (sound) => {
        let left = Math.random() * sound.clips.reduce((sum, x) => sum + x.weight, 0)
        const clip = sound.clips.find((x) => (left -= x.weight) <= 0) ?? sound.clips[0]
        const [least, most] = sound.delay
        const delay = (least + Math.random() * (most - least)) / playback.speed
        const buffer = await load(clip.key)
        if (!buffer || current !== asked) return
        const source = from.createBufferSource()
        const loudness = from.createGain()
        source.buffer = buffer
        source.playbackRate.value = Math.max(0.1, around(sound.pitch, sound.pitchVariation))
        loudness.gain.value = Math.max(0, around(sound.volume, sound.volumeVariation))
        source.connect(loudness).connect(volume!)
        playing.push(source)
        source.start(Math.max(from.currentTime, began + delay))
        await new Promise((resolve) => (source.onended = resolve))
      })
    )
  }

  function stop() {
    asked++
    for (const source of playing) source.stop()
    playing = []
  }

  watch(
    () => playback.isMuted,
    (x) => volume && (volume.gain.value = x ? 0 : 1)
  )
  onScopeDispose(() => {
    stop()
    void context?.close()
  })
  return { prepare, start, stop }
}
