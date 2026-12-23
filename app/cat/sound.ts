/** Every sound of the cat page is made here, so there are no recordings to load. */

const BPM = 126
const STEP = 60 / BPM / 4

/** Semitones above A3, one for each sixteenth. Four bars, then again. */
const o = null
const MELODY = [
  12, o, o, 15, o, o, 19, o, 17, o, 15, o, 12, o, 10, o,
  12, o, o, 15, o, o, 19, o, 22, o, 19, o, 24, o, o, o,
  20, o, o, 19, o, o, 15, o, 17, o, 15, o, 12, o, 15, o,
  17, o, 17, 19, o, 17, o, 14, o, 10, o, 14, 17, o, 19, o,
]
/** The lowest note of each bar. */
const BASS = [-12, -12, -16, -14]

const pitch = (semitones: number) => 220 * 2 ** (semitones / 12)

let context: AudioContext | undefined
let output: GainNode
let noise: AudioBuffer
let isMuted = false
let playing: { timer: number; music: GainNode } | undefined

/** Browsers only allow sound after a click, so this is first called from one. */
function audio() {
  if (!context) {
    context = new AudioContext()
    output = context.createGain()
    output.gain.value = isMuted ? 0 : 0.5
    output.connect(context.createDynamicsCompressor()).connect(context.destination)
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const samples = noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  }
  if (context.state === 'suspended' && !document.hidden) void context.resume()
  return context
}

/** A volume that jumps up and fades away. */
function envelope(at: number, volume: number, length: number, to: AudioNode = output) {
  const gain = context!.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  gain.connect(to)
  return gain
}

function tone(type: OscillatorType, from: number, to: number, at: number, length: number, volume: number, target?: AudioNode) {
  const oscillator = context!.createOscillator()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(from, at)
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length)
  oscillator.connect(envelope(at, volume, length, target))
  oscillator.start(at)
  oscillator.stop(at + length)
}

function hiss(at: number, length: number, volume: number, above: number, target?: AudioNode) {
  const source = context!.createBufferSource()
  const filter = context!.createBiquadFilter()
  source.buffer = noise
  filter.type = 'highpass'
  filter.frequency.value = above
  source.connect(filter).connect(envelope(at, volume, length, target))
  source.start(at, Math.random() * 0.5, length)
}

export function setMuted(muted: boolean) {
  isMuted = muted
  if (context) output.gain.setTargetAtTime(muted ? 0 : 0.5, context.currentTime, 0.02)
}

export function meow() {
  const { currentTime: at } = audio()
  const height = 0.85 + Math.random() * 0.5
  const length = 0.35 + Math.random() * 0.3
  const voice = context!.createOscillator()
  const mouth = context!.createBiquadFilter()
  const gain = context!.createGain()
  voice.type = 'sawtooth'
  voice.frequency.setValueAtTime(430 * height, at)
  voice.frequency.linearRampToValueAtTime(720 * height, at + length * 0.35)
  voice.frequency.linearRampToValueAtTime(390 * height, at + length)
  // The mouth opens and closes again: "me-ow".
  mouth.type = 'bandpass'
  mouth.Q.value = 3.5
  mouth.frequency.setValueAtTime(700, at)
  mouth.frequency.linearRampToValueAtTime(2100, at + length * 0.4)
  mouth.frequency.linearRampToValueAtTime(600, at + length)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(0.4, at + 0.06)
  gain.gain.setValueAtTime(0.4, at + length * 0.6)
  gain.gain.linearRampToValueAtTime(0, at + length)
  voice.connect(mouth).connect(gain).connect(output)
  voice.start(at)
  voice.stop(at + length)
}

export function purr() {
  const { currentTime: at } = audio()
  for (let i = 0; i < 22; i++) tone('triangle', 95, 48, at + i * 0.042, 0.04, 0.5 * Math.sin(((i + 1) / 23) * Math.PI))
}

/** `size` is how big the cat is that landed, `force` how hard, from 0 to 1. */
export function boing(size: number, force: number) {
  if (!context) return
  const height = 24000 / size
  tone('sine', height, height * 1.7, context.currentTime, 0.13, 0.16 * force)
}

export function startMusic(onBeat: () => void) {
  if (playing) return
  const { currentTime } = audio()
  const music = context!.createGain()
  music.gain.value = 0.6
  music.connect(output)
  let step = 0
  let next = currentTime + 0.08

  // Notes are handed over a little early, so a busy page doesn't make the music stumble.
  const schedule = () => {
    // A tab in the background falls behind. Skip what it missed.
    if (next < context!.currentTime) next = context!.currentTime + 0.05
    while (next < context!.currentTime + 0.15) {
      const note = MELODY[step % MELODY.length]
      const bass = BASS[Math.floor(step / 16) % BASS.length]!
      if (step % 4 === 0) {
        tone('sine', 150, 42, next, 0.2, 0.9, music)
        window.setTimeout(onBeat, (next - context!.currentTime) * 1000)
      }
      if (step % 8 === 4) hiss(next, 0.14, 0.25, 1400, music)
      if (step % 4 === 2) {
        hiss(next, 0.05, 0.14, 7000, music)
        tone('sawtooth', pitch(bass + 12), pitch(bass + 12), next, 0.13, 0.13, music)
      }
      if (step % 2 === 0) tone('triangle', pitch(bass), pitch(bass), next, 0.16, 0.3, music)
      if (note != null) tone('square', pitch(note), pitch(note), next, 0.17, 0.11, music)
      step++
      next += STEP
    }
  }
  schedule()
  playing = { timer: window.setInterval(schedule, 30), music }
}

export function stopMusic() {
  if (!playing) return
  window.clearInterval(playing.timer)
  playing.music.gain.setTargetAtTime(0, context!.currentTime, 0.04)
  const { music } = playing
  window.setTimeout(() => music.disconnect(), 400)
  playing = undefined
}

/** No music from a tab nobody looks at. */
export function pauseSound(isPaused: boolean) {
  void (isPaused ? context?.suspend() : context?.resume())
}

export function closeSound() {
  stopMusic()
  void context?.close()
  context = undefined
}
