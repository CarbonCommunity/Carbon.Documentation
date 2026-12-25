import { ref } from 'vue'
import type { PlacementContext } from '../model/stack'
import { fontDef } from '../model/types'

// How large a text is, for boxes that take their size from it. Close to the game, not the same to the pixel.

/** Counts up when a font arrives, so everything that was measured without it is measured again. */
const arrived = ref(0)
const sizes = new Map<string, { w: number; h: number }>()
let pen: CanvasRenderingContext2D | null = null

function start() {
  pen = document.createElement('canvas').getContext('2d')
  document.fonts.addEventListener('loadingdone', () => {
    sizes.clear()
    arrived.value++
  })
}

/** The lines a text takes in a width. Words that are too long are cut, like in the game. */
function linesIn(text: string, width: number, widthOf: (x: string) => number): number {
  let lines = 0
  for (const paragraph of text.split('\n')) {
    let line = ''
    lines++
    for (const word of paragraph.split(/(?<= )/)) {
      if (widthOf((line + word).trimEnd()) <= width) {
        line += word
        continue
      }
      if (line) lines++
      line = ''
      for (const letter of word) {
        if (line && widthOf(line + letter) > width) {
          lines++
          line = ''
        }
        line += letter
      }
    }
  }
  return lines
}

export const measureText: PlacementContext['measure'] = (text, { font, fontSize }, width) => {
  // Read, so what uses the size follows it.
  void arrived.value
  if (!pen) start()
  const key = `${font}|${fontSize}|${width ?? ''}|${text}`
  const known = sizes.get(key)
  if (known) return known
  if (!pen) return { w: 0, h: 0 }

  const { css, weight = 400 } = fontDef(font)
  pen.font = `${weight} ${fontSize}px ${css}`
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = pen.measureText('x')
  const widthOf = (x: string) => pen!.measureText(x).width
  // Whole pixels, so that rounding never sends the last word to another line.
  const size = {
    w: Math.ceil(Math.max(...text.split('\n').map(widthOf))),
    h: Math.ceil((width === undefined ? text.split('\n').length : linesIn(text, width, widthOf)) * (fontBoundingBoxAscent + fontBoundingBoxDescent)),
  }
  if (sizes.size > 2000) sizes.clear()
  sizes.set(key, size)
  return size
}
