import { reactive, ref } from 'vue'

const ZOOM_MIN = 0.25
const ZOOM_MAX = 8
export const ZOOM_STEP = 1.25
/** Screen pixels for one pixel of the game, at most. A small pane starts small, so zoom alone doesn't say enough. */
const MAX_EFF_SCALE = 10

/** The scale at which the whole screen fits the pane. The canvas keeps it up to date. */
export const fitScale = ref(1)

/** 1 fits the pane. */
export const zoom = ref(1)
export const pan = reactive({ x: 0, y: 0 })

function clampZoom(z: number): number {
  const max = Math.max(ZOOM_MAX, MAX_EFF_SCALE / Math.max(0.01, fitScale.value))
  return Math.min(max, Math.max(ZOOM_MIN, z))
}

export function resetView() {
  zoom.value = 1
  pan.x = 0
  pan.y = 0
}

/** Zooms and keeps the point that is this far from the middle of the pane where it is. */
export function zoomAt(offX: number, offY: number, factor: number) {
  const z1 = clampZoom(zoom.value * factor)
  const k = z1 / zoom.value
  if (k === 1) return
  pan.x = k * pan.x + (1 - k) * offX
  pan.y = k * pan.y + (1 - k) * offY
  zoom.value = z1
}
