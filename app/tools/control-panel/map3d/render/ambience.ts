import type { AmbientLayer, AmbientSound } from '../../../rust-files/ambience'
import type { AssetClient } from '../../../rust-files/client'
import type { EffectSound } from '../../../rust-files/effect'
import { outputOf } from '../../../sound'
import { VolumeType } from './environment-volumes'

/** Where the listener is. */
export interface Place {
  /** Bits, like those of the map. */
  biome: number
  topology: number
  /** The types of the environment volumes around. */
  environment: number
  isUnderWater: boolean
  hour: number
}

/** The weather here never changes: a clear day with a light wind. */
const WEATHER = { rain: 0, wind: 0.2, snow: 0, waves: 1 }
/** Seconds between two looks at where the listener is. */
const LOOK = 0.5
/** Short sounds that stay ready. */
const KEPT = 24

interface Playing {
  sound: AmbientSound
  gain: GainNode
  source: AudioBufferSourceNode | null
}

const between = ([least, most]: [number, number]) => least + Math.random() * (most - least)
const around = (value: number, by: number) => value * (1 + (Math.random() * 2 - 1) * by)

function valueAt(points: AmbientSound['time'], hour: number) {
  const next = points.findIndex(([at]) => at > hour)
  if (!points.length) return 0
  if (next < 0) return points.at(-1)![1]
  if (next === 0) return points[0][1]
  const [[from, a], [to, b]] = [points[next - 1], points[next]]
  return a + ((b - a) * (hour - from)) / (to - from)
}

/** How well a sound fits a place, -1 if it doesn't. */
export function fits(sound: AmbientSound, place: Place) {
  const isIn = (value: number, [least, most]: [number, number]) => value >= least && value <= most
  const isUnderground = (place.environment & (VolumeType.Underground | VolumeType.TrainTunnels)) !== 0
  if (sound.environment ? !(place.environment & sound.environment) : isUnderground) return -1
  if (!(sound.biomes & place.biome) || (sound.topologies !== -1 && !(sound.topologies & place.topology))) return -1
  if (!isIn(WEATHER.rain, sound.rain) || !isIn(WEATHER.wind, sound.wind) || !isIn(WEATHER.snow, sound.snow) || !isIn(WEATHER.waves, sound.waves)) return -1
  return valueAt(sound.time, place.hour)
}

/** The one that fits best. The lists go from general to special, so of equals the last one is meant. */
export function bestOf(sounds: AmbientSound[], place: Place) {
  let best: AmbientSound | null = null
  let most = 0
  for (const sound of sounds) {
    const value = fits(sound, place)
    if (value >= most) {
      best = sound
      most = value
    }
  }
  return best
}

/** The sounds of the island around someone on foot: wind, waves, insects, and birds or wolves now and then. */
export class Ambience {
  private readonly context = new AudioContext()
  private readonly output: GainNode
  private layers: AmbientLayer[] = []
  private readonly playing = new Map<AmbientLayer, Playing>()
  /** When each call is heard next. */
  private readonly due = new Map<AmbientSound, number>()
  private readonly ready = new Map<string, Promise<AudioBuffer | null>>()
  private wait = 0
  private isGone = false

  constructor(
    private readonly client: AssetClient,
    private readonly placeOf: () => Place
  ) {
    this.output = this.context.createGain()
    this.output.gain.value = 0
    this.output.gain.setTargetAtTime(1, 0, 0.6)
    this.output.connect(outputOf(this.context))
    if (this.context.state !== 'running') void this.context.resume().catch(() => {})
    void client.ambience().then((layers) => (this.layers = layers)).catch(() => {})
  }

  update(seconds: number) {
    this.wait -= seconds
    if (this.wait > 0 || !this.layers.length || this.context.state !== 'running') return
    this.wait = LOOK
    const place = this.placeOf()
    const now = this.context.currentTime
    for (const layer of this.layers) {
      const isHeard = place.isUnderWater ? layer.isUnderWater : layer.isAboveWater
      this.loop(layer, isHeard ? bestOf(layer.loops, place) : null)
      if (!isHeard) continue
      for (const call of layer.calls) {
        if (!call.sounds.length || fits(call, place) < 0) {
          this.due.delete(call)
          continue
        }
        const due = this.due.get(call)
        // Not all at once right after arriving.
        if (due === undefined) this.due.set(call, now + Math.random() * between(call.pause))
        else if (due <= now) {
          this.due.set(call, now + between(call.pause))
          void this.call(call.sounds[Math.floor(Math.random() * call.sounds.length)])
        }
      }
    }
  }

  private loop(layer: AmbientLayer, wanted: AmbientSound | null) {
    const old = this.playing.get(layer)
    if (old?.sound === (wanted ?? undefined)) return
    const { context } = this
    if (old) {
      this.playing.delete(layer)
      old.gain.gain.setTargetAtTime(0, context.currentTime, layer.fade / 4)
      setTimeout(() => {
        old.source?.stop()
        old.gain.disconnect()
      }, layer.fade * 1500)
    }
    if (!wanted?.sounds.length) return
    const [sound] = wanted.sounds
    const gain = context.createGain()
    gain.gain.value = 0
    gain.connect(this.output)
    const next: Playing = { sound: wanted, gain, source: null }
    this.playing.set(layer, next)
    void this.read(sound.clips[0].key).then((buffer) => {
      if (!buffer || this.isGone || this.playing.get(layer) !== next) return
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.connect(gain)
      // From anywhere in it, so walks don't all begin the same.
      source.start(0, Math.random() * buffer.duration)
      next.source = source
      gain.gain.setTargetAtTime(sound.volume, context.currentTime, layer.fade / 4)
    })
  }

  /** From somewhere around, not very close. */
  private async call(sound: EffectSound) {
    let left = Math.random() * sound.clips.reduce((sum, x) => sum + x.weight, 0)
    const clip = sound.clips.find((x) => (left -= x.weight) <= 0) ?? sound.clips[0]
    let pending = this.ready.get(clip.key)
    if (!pending) {
      pending = this.read(clip.key)
      this.ready.set(clip.key, pending)
      if (this.ready.size > KEPT) this.ready.delete(this.ready.keys().next().value!)
    }
    const buffer = await pending
    if (!buffer || this.isGone) return
    const { context } = this
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = Math.max(0.1, around(sound.pitch, sound.pitchVariation))
    const gain = context.createGain()
    gain.gain.value = Math.max(0, around(sound.volume, sound.volumeVariation)) * (0.5 + Math.random() * 0.5)
    source.connect(gain).connect(new StereoPannerNode(context, { pan: Math.random() * 1.6 - 0.8 })).connect(this.output)
    source.start()
  }

  private read(key: string) {
    return this.client.soundOf(key).then((x) => (x && !this.isGone ? this.context.decodeAudioData(x.bytes.slice().buffer as ArrayBuffer) : null)).catch(() => null)
  }

  /** Fades out, then lets go of everything. */
  dispose() {
    if (this.isGone) return
    this.isGone = true
    this.output.gain.setTargetAtTime(0, this.context.currentTime, 0.15)
    setTimeout(() => void this.context.close(), 900)
  }
}
