import { computed, ref } from 'vue'

/** Browsers only offer this on https and localhost. The picture stays in this browser. */
export const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function'

export const stream = ref<MediaStream | null>(null)
export const starting = ref(false)
export const error = ref<string | null>(null)
export const active = computed(() => !!stream.value)

// --- design-over-scene compositing — view settings (not persisted); the pane's controls drive them ---
export const asBackdrop = ref(false)
export const layoutOpacity = ref(1) // 0..1 over the whole design (NOT per-element opacity — at 0 the design
// vanishes but selection chrome stays, so you can place boxes against the real game)
export const videoOpacity = ref(1) // 0..1 of the backdrop video

// Manual alignment: the game viewport is an unknown sub-rectangle of the capture (OS title bar, window
// borders, monitor framing) and nothing in the stream says where. Each value trims that % off its
// edge; the remaining region is stretched to fill the canvas (top → drops a title bar).
export const cropTop = ref(0)
export const cropRight = ref(0)
export const cropBottom = ref(0)
export const cropLeft = ref(0)
export function resetBackdropAlign() {
  cropTop.value = 0
  cropRight.value = 0
  cropBottom.value = 0
  cropLeft.value = 0
}

export function stopSharing() {
  stream.value?.getTracks().forEach((t) => t.stop())
  stream.value = null
}

export async function startSharing() {
  if (!supported || starting.value || stream.value) return
  error.value = null
  starting.value = true
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
    // The browser's own "Stop sharing" bar (or closing the shared window) ends the track — reflect it.
    s.getVideoTracks().forEach((t) => t.addEventListener('ended', stopSharing))
    stream.value = s
  } catch (e) {
    const name = (e as DOMException)?.name
    // Dismissing the picker / denying permission isn't an error worth surfacing.
    if (name !== 'AbortError' && name !== 'NotAllowedError') error.value = (e as Error)?.message ?? 'The browser didn’t share the screen.'
  } finally {
    starting.value = false
  }
}
