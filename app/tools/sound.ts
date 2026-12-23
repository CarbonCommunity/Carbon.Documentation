import { reactive, watch } from 'vue'

const KEY = 'carbon-sound'

/** Whether the map editor and the 3D map make sounds, and how loud. The same for both, and remembered. */
export const soundSettings = reactive({ isOn: true, volume: 0.7 })

const outputs = new Map<AudioContext, GainNode>()
const level = () => (soundSettings.isOn ? soundSettings.volume : 0)

function read(text: string | null) {
  try {
    const saved = JSON.parse(text ?? '{}') ?? {}
    if (typeof saved.isOn === 'boolean') soundSettings.isOn = saved.isOn
    if (Number.isFinite(saved.volume)) soundSettings.volume = Math.min(1, Math.max(0, saved.volume))
  } catch {
    // Unreadable counts as nothing saved.
  }
}

if (import.meta.client) {
  try {
    read(localStorage.getItem(KEY))
  } catch {
    // Blocked storage: the defaults are fine.
  }
  // Changed in another tab.
  window.addEventListener('storage', (event: StorageEvent) => event.key === KEY && read(event.newValue))
  watch(soundSettings, () => {
    for (const [context, gain] of outputs) {
      if (context.state === 'closed') outputs.delete(context)
      else gain.gain.setTargetAtTime(level(), context.currentTime, 0.05)
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(soundSettings))
    } catch {
      // Then it lasts until the page closes.
    }
  })
}

/** Where to connect sounds to instead of the speakers, so the settings count for them. */
export function outputOf(context: AudioContext) {
  let gain = outputs.get(context)
  if (!gain) {
    gain = context.createGain()
    gain.gain.value = level()
    gain.connect(context.destination)
    outputs.set(context, gain)
  }
  return gain
}
