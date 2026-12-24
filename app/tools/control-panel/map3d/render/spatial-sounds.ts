import type * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { EffectSound } from '../../../rust-files/effect'
import { outputOf } from '../../../sound'

const around = (value: number, by: number) => value * (1 + (Math.random() * 2 - 1) * by)

/** The game's sounds, heard from where they are on the map. */
export class SpatialSounds {
  private context: AudioContext | null = null
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>()

  constructor(private readonly client: AssetClient) {}

  /** Browsers only let a page make a sound after a key or a click. */
  wake() {
    this.context ??= new AudioContext()
    if (this.context.state !== 'running') void this.context.resume()
  }

  private load(key: string) {
    let pending = this.buffers.get(key)
    if (!pending) {
      this.context ??= new AudioContext()
      const { context } = this
      pending = this.client.soundOf(key).then((sound) => (sound ? context.decodeAudioData(sound.bytes.slice().buffer as ArrayBuffer) : null)).catch(() => null)
      this.buffers.set(key, pending)
    }
    return pending
  }

  /** So they are there when they are needed. */
  prepare(sounds: EffectSound[]) {
    return Promise.all(sounds.flatMap((x) => x.clips.map((clip) => this.load(clip.key))))
  }

  listen(camera: THREE.Camera) {
    if (!this.context) return
    const { listener } = this.context
    const m = camera.matrixWorld.elements
    const at = [m[12], m[13], m[14]] as const
    if (!listener.positionX) {
      // Firefox
      listener.setPosition(...at)
      listener.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6])
      return
    }
    listener.positionX.value = at[0]
    listener.positionY.value = at[1]
    listener.positionZ.value = at[2]
    listener.forwardX.value = -m[8]
    listener.forwardY.value = -m[9]
    listener.forwardZ.value = -m[10]
    listener.upX.value = m[4]
    listener.upY.value = m[5]
    listener.upZ.value = m[6]
  }

  /** `at` is on the map, where z goes the other way than in the picture. */
  play(sounds: EffectSound[], at: THREE.Vector3) {
    const { context } = this
    if (!context) return
    const asked = context.currentTime
    for (const sound of sounds) {
      let left = Math.random() * sound.clips.reduce((sum, x) => sum + x.weight, 0)
      const clip = sound.clips.find((x) => (left -= x.weight) <= 0) ?? sound.clips[0]
      if (!clip) continue
      const [least, most] = sound.delay
      const when = asked + least + Math.random() * (most - least)
      void this.load(clip.key).then((buffer) => {
        if (!buffer || context.state === 'closed') return
        const source = context.createBufferSource()
        source.buffer = buffer
        source.playbackRate.value = Math.max(0.1, around(sound.pitch, sound.pitchVariation))
        const loudness = context.createGain()
        loudness.gain.value = Math.max(0, around(sound.volume, sound.volumeVariation))
        const place = new PannerNode(context, { panningModel: 'HRTF', refDistance: 2.5, positionX: at.x, positionY: at.y, positionZ: -at.z })
        source.connect(loudness).connect(place).connect(outputOf(context))
        source.start(Math.max(context.currentTime, when))
      })
    }
  }

  dispose() {
    void this.context?.close()
    this.context = null
  }
}
