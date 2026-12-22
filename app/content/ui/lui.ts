/** The parts of Rust's UI the pictures and the playground share: rectangles made of anchors and offsets. */

/** xMin, yMin, xMax, yMax, in the order LuiPosition and LuiOffset take them. */
export type Rect = [number, number, number, number]

export type Align = `${'Upper' | 'Middle' | 'Lower'}${'Left' | 'Center' | 'Right'}`

export interface UiElement {
  id?: string
  /** The id of another element. Without one the element sits on the screen. */
  parent?: string
  at: Rect
  offset?: Rect
  /** Rust's "r g b a", or any CSS color. */
  color?: string
  text?: string
  size?: number
  textColor?: string
  align?: Align
  bold?: boolean
  /** Cuts off children that stick out. */
  clip?: boolean
}

/** Rust draws UI on a canvas of this size and scales it to the monitor. */
export const CANVAS = { width: 1280, height: 720 }

export const PRESETS: Record<string, Rect> = {
  UpperLeft: [0, 1, 0, 1],
  UpperCenter: [0.5, 1, 0.5, 1],
  UpperRight: [1, 1, 1, 1],
  MiddleLeft: [0, 0.5, 0, 0.5],
  MiddleCenter: [0.5, 0.5, 0.5, 0.5],
  MiddleRight: [1, 0.5, 1, 0.5],
  LowerLeft: [0, 0, 0, 0],
  LowerCenter: [0.5, 0, 0.5, 0],
  LowerRight: [1, 0, 1, 0],
  Full: [0, 0, 1, 1],
}

export const presetOf = (at: Rect) => Object.keys(PRESETS).find((name) => PRESETS[name].every((value, i) => value === at[i]))

/** "r g b a" from 0 to 1, as Rust wants it. */
export function toRustColor(hex: string, alpha = 1) {
  const parts = [1, 3, 5].map((i) => +(parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(2))
  return [...parts, +alpha.toFixed(2)].join(' ')
}

export function toCss(color?: string) {
  const parts = color?.match(/^[\d.]+( [\d.]+){2,3}$/) && color!.split(' ').map(Number)
  if (!parts) return color
  const [r, g, b, a = 1] = parts
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)} / ${a})`
}
