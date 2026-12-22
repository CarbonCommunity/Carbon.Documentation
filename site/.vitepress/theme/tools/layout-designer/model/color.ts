import type { ColorRGBA } from './types'

/** Reads `r g b a` with 0 to 1 like Unity, or 0 to 255 like the web. The last one can be left out. */
function readChannels(text: string): ColorRGBA | null {
  const parts = text.trim().split(/[\s,]+/).filter(Boolean)
  const numbers = parts.map(Number)
  if (parts.length < 3 || parts.length > 4 || numbers.some((n) => Number.isNaN(n) || n < 0)) return null
  const isUnity = parts.some((x) => x.includes('.')) || numbers.every((n) => n <= 1)
  const most = isUnity ? 1 : 255
  if (numbers.some((n) => n > most)) return null
  const [r, g, b, a = 1] = numbers.map((n) => n / most)
  return { r, g, b, a }
}

/** Reads `#RGB`, `#RRGGBB` and `#RRGGBBAA`, with or without the `#`. */
function readHex(text: string): ColorRGBA | null {
  let hex = text.trim().replace(/^#/, '')
  if (/^[\da-f]{3}$/i.test(hex)) hex = [...hex].map((x) => x + x).join('')
  if (/^[\da-f]{6}$/i.test(hex)) hex += 'ff'
  if (!/^[\da-f]{8}$/i.test(hex)) return null
  const [r, g, b, a] = [0, 2, 4, 6].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  return { r, g, b, a }
}

export const readColor = (text: string) => readHex(text) ?? readChannels(text)

const short = (n: number) => String(Math.round(n * 1000) / 1000)
export const writeChannels = ({ r, g, b, a }: ColorRGBA) => [r, g, b, a].map(short).join(' ')

const pair = (n: number) =>
  Math.round(Math.min(1, Math.max(0, n)) * 255)
    .toString(16)
    .padStart(2, '0')
export const writeHex = ({ r, g, b }: ColorRGBA) => `#${pair(r)}${pair(g)}${pair(b)}`
