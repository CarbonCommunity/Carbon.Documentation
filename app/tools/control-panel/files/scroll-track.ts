/** Scrollbars on Windows have a button at each end, as tall as the bar is wide. */
const HAS_BUTTONS = navigator.userAgent.includes('Windows')
/** Where scrollbars lie over the page and take no room. */
const NARROW = 8

export interface Track {
  /** From the top of what the box is placed in. */
  top: number
  width: number
  height: number
  /** Where on the bar something is that is this far down in the box. */
  at: (y: number) => number
}

/** The vertical scrollbar of a box, to draw on it. Null when there is nothing to scroll. */
export function trackOf(box: HTMLElement): Track | null {
  const { clientHeight: height, scrollHeight, offsetTop: top } = box
  if (!height || scrollHeight <= height) return null
  const bar = box.offsetWidth - box.clientWidth
  const button = HAS_BUTTONS ? bar : 0
  return { top, width: bar || NARROW, height, at: (y) => button + (y / scrollHeight) * (height - 2 * button) }
}
