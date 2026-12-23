import type { AssetClient } from '../rust-files/client'
import { type FontAtlas, type FontData, GLYPH_SIZE } from '../rust-files/font'
import { PictureRenderer } from '../rust-files/render/picture-renderer'

const LARGEST_ATLAS = 4096
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/

/** Something to read in each script, the first a font has all letters of is shown. */
const SAMPLES = [
  { name: /emoji/, text: '😀🎉🔥👍🚗🍄⚡⭐', short: '😀' },
  { name: /arabic/, text: 'مرحبا بالعالم', short: 'أب' },
  { name: /hebrew/, text: 'שלום עולם', short: 'אב' },
  { name: /japanese/, text: 'こんにちは世界', short: 'あア' },
  { name: /korean/, text: '안녕하세요', short: '한글' },
  { name: /chinese/, text: '你好世界', short: '你好' },
  { name: null, text: 'The quick brown fox jumps over the lazy dog\n0123456789', short: 'Aa' },
  { name: null, text: 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG', short: 'AB' },
  { name: null, text: '0123456789', short: '12' },
]

export interface PaintOptions {
  /** Of a line, in pixels of the page. */
  size: number
  /** Lines are broken to stay within this. */
  width: number
  /** For a single line. The canvas gets as high as the text without it. */
  height?: number
  color: [number, number, number]
  isCentered?: boolean
  /** Centers what can be seen, not the line it is on. For something large on its own. */
  isInkCentered?: boolean
}

let count = 0

/** Writes with a font of the game, whether it is a file or a picture of its letters. */
export class FontPainter {
  /** What can be seen of its characters, in order. Accents that go on another letter are last. */
  readonly shown: number[]
  private readonly places: Map<number, number>
  private readonly context = document.createElement('canvas').getContext('2d')!

  private constructor(
    readonly data: FontData,
    private readonly path: string,
    private readonly face: FontFace | null,
    private readonly picture: { width: number; height: number; pixels: Uint8Array } | null
  ) {
    this.places = new Map(data.characters.map((x, i) => [x, i]))
    const shown = data.characters.filter((x) => !/[\p{Z}\p{C}]/u.test(String.fromCodePoint(x)) || isPrivate(x))
    const isAccent = (code: number) => /\p{M}/u.test(String.fromCodePoint(code))
    this.shown = [...shown.filter((x) => !isAccent(x)), ...shown.filter(isAccent)]
  }

  /** Null when the path leads to no font. */
  static async open(client: AssetClient, path: string): Promise<FontPainter | null> {
    const data = await client.font(path)
    if (!data) return null
    if (data.file) {
      const face = new FontFace(`rust-font-${++count}`, data.file as Uint8Array<ArrayBuffer>)
      await face.load()
      document.fonts.add(face)
      return new FontPainter(data, path, face, null)
    }
    const found = await client.picture(path, LARGEST_ATLAS)
    const renderer = new PictureRenderer()
    try {
      const canvas = found && renderer.draw(found)
      if (!canvas) throw new Error('This computer’s graphics can’t show the picture this font is in.')
      const { width, height } = canvas
      const copy = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })!
      copy.drawImage(canvas, 0, 0)
      const colors = copy.getImageData(0, 0, width, height).data
      const pixels = new Uint8Array(width * height)
      // Unity keeps the letters in a gray picture, and Ferrite in the transparency of a white one.
      for (let i = 0; i < pixels.length; i++) pixels[i] = Math.min(colors[i * 4], colors[i * 4 + 3])
      return new FontPainter(data, path, null, { width, height, pixels })
    } finally {
      renderer.dispose()
    }
  }

  dispose() {
    if (this.face) document.fonts.delete(this.face)
  }

  get atlasSize() {
    return this.picture && `${this.picture.width} × ${this.picture.height}`
  }

  has(character: string) {
    return /\s/.test(character) || this.places.has(character.codePointAt(0)!)
  }

  /** Something this font can write. Fonts of icons get some of those. */
  get sample(): { text: string; short: string } {
    const canWrite = (text: string) => [...text].every((x) => this.has(x))
    const found = SAMPLES.find((x) => (!x.name || x.name.test(this.path)) && canWrite(x.text))
    if (found) return found
    const letters = this.shown.filter((x) => isPrivate(x) || /\p{L}/u.test(String.fromCodePoint(x)))
    const all = letters.length > 1 ? letters : this.shown
    const amount = Math.min(24, all.length)
    const some = Array.from({ length: amount }, (_, i) => String.fromCodePoint(all[Math.floor((i * all.length) / amount)]))
    return { text: some.join(' '), short: some.slice(0, 2).join('') }
  }

  paint(canvas: HTMLCanvasElement, text: string, { size, width, height, color, isCentered, isInkCentered }: PaintOptions) {
    const scale = Math.min(devicePixelRatio, 2)
    const { atlas } = this.data
    const pixels = size * scale
    const font = `${pixels}px "${this.face?.family}"`
    this.context.font = font
    const measured = atlas ? null : this.context.measureText('Hg')
    let ascent = atlas ? (atlas.ascent / atlas.size) * pixels : measured!.fontBoundingBoxAscent
    const lineHeight = atlas ? (atlas.lineHeight / atlas.size) * pixels : ascent + measured!.fontBoundingBoxDescent
    const known = [...text].filter((x) => x === '\n' || this.has(x)).join('')
    const lines = known.split('\n').flatMap((x) => this.break(x, width * scale, pixels))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.ceil(height ? height * scale : lines.length * lineHeight))
    const context = canvas.getContext('2d')!
    const ink = this.inkOf(lines[0], pixels)
    // One font says its letters are lower than they are.
    ascent = Math.max(ascent, Math.min(ink.above, lineHeight))
    // Halfway up a capital is in the middle, whatever a font says about its lines.
    let top = height ? canvas.height / 2 + pixels * 0.36 - ascent : 0
    if (isInkCentered) top = (canvas.height + ink.above + ink.below) / 2 - ink.below - ascent
    const image = atlas && context.createImageData(canvas.width, canvas.height)
    context.font = font
    context.fillStyle = `rgb(${color.join(' ')})`
    lines.forEach((line, i) => {
      const free = canvas.width - this.measure(line, pixels)
      const left = isCentered ? free / 2 : RIGHT_TO_LEFT.test(line) ? free : 0
      const baseline = top + i * lineHeight + ascent
      if (image) this.stamp(image, atlas, line, left, baseline, pixels / atlas.size, color)
      else context.fillText(line, left, baseline)
    })
    if (image) context.putImageData(image, 0, 0)
  }

  private measure(text: string, pixels: number): number {
    const { atlas } = this.data
    if (!atlas) {
      return this.context.measureText(text).width
    }
    let width = 0
    for (const character of text) width += this.advanceOf(atlas, character)
    return (width * pixels) / atlas.size
  }

  /** How far a line goes up and down from where it stands. */
  private inkOf(text: string, pixels: number) {
    const { atlas } = this.data
    if (!atlas) {
      const { actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = this.context.measureText(text)
      return { above, below }
    }
    let above = 0
    let below = -Infinity
    for (const character of text) {
      const at = (this.places.get(character.codePointAt(0)!) ?? -1) * GLYPH_SIZE
      if (at < 0 || !atlas.glyphs[at + 7]) continue
      above = Math.max(above, atlas.glyphs[at + 5] + atlas.glyphs[at + 7])
      below = Math.max(below, -atlas.glyphs[at + 5])
    }
    const scale = pixels / atlas.size
    return { above: above * scale, below: Number.isFinite(below) ? below * scale : 0 }
  }

  private advanceOf(atlas: FontAtlas, character: string) {
    const place = this.places.get(character.codePointAt(0)!)
    return place === undefined ? atlas.size / 4 : atlas.glyphs[place * GLYPH_SIZE + 8]
  }

  /** At spaces, and inside a word that doesn't fit on a line of its own. */
  private break(text: string, width: number, pixels: number): string[] {
    const lines = ['']
    for (const word of text.split(/(?<=\s)/)) {
      if (lines.at(-1) && this.measure(lines.at(-1) + word.trimEnd(), pixels) > width) lines.push('')
      if (this.measure(word, pixels) <= width) {
        lines[lines.length - 1] += word
        continue
      }
      for (const character of word) {
        if (lines.at(-1) && this.measure(lines.at(-1) + character, pixels) > width) lines.push('')
        lines[lines.length - 1] += character
      }
    }
    return lines
  }

  /** Copies a line out of the picture. Most say how far each point is from an edge, which stays sharp at any size. */
  private stamp(image: ImageData, { glyphs, spread }: FontAtlas, line: string, left: number, baseline: number, scale: number, color: number[]) {
    const { width, height, pixels } = this.picture!
    const characters = RIGHT_TO_LEFT.test(line) ? [...line].reverse() : [...line]
    let pen = left
    for (const character of characters) {
      const at = (this.places.get(character.codePointAt(0)!) ?? -1) * GLYPH_SIZE
      if (at >= 0 && glyphs[at + 6] > 0 && glyphs[at + 7] > 0) {
        const [u0, v0, u1, v1, x, y, w, h] = glyphs.subarray(at, at + 8)
        const isFlipped = glyphs[at + 9] === 1
        const sharpness = spread * 2 * scale
        const edge = spread * scale
        const x0 = pen + x * scale
        const y0 = baseline - y * scale
        for (let row = Math.max(0, Math.floor(y0 - h * scale - edge)); row < Math.min(image.height, y0 + edge); row++) {
          for (let column = Math.max(0, Math.floor(x0 - edge)); column < Math.min(image.width, x0 + w * scale + edge); column++) {
            const across = (column + 0.5 - x0) / (w * scale)
            const up = (y0 - row - 0.5) / (h * scale)
            const sx = (u0 + (u1 - u0) * (isFlipped ? up : across)) * width - 0.5
            const sy = height - (v0 + (v1 - v0) * (isFlipped ? across : up)) * height - 0.5
            const cx = Math.max(0, Math.min(width - 2, Math.floor(sx)))
            const cy = Math.max(0, Math.min(height - 2, Math.floor(sy)))
            const fx = Math.max(0, Math.min(1, sx - cx))
            const fy = Math.max(0, Math.min(1, sy - cy))
            const i = cy * width + cx
            const upper = pixels[i] * (1 - fx) + pixels[i + 1] * fx
            const lower = pixels[i + width] * (1 - fx) + pixels[i + width + 1] * fx
            const value = (upper * (1 - fy) + lower * fy) / 255
            const alpha = spread ? Math.max(0, Math.min(1, (value - 0.5) * sharpness + 0.5)) : value
            const to = (row * image.width + column) * 4
            if (alpha * 255 > image.data[to + 3]) image.data.set([color[0], color[1], color[2], alpha * 255], to)
          }
        }
      }
      pen += this.advanceOf(this.data.atlas!, character) * scale
    }
  }
}

/** Icons have numbers that mean nothing outside of their font. */
export const isPrivate = (code: number) => (code >= 0xe000 && code <= 0xf8ff) || code >= 0xf0000

/** An icon written the way C# takes it, because on its own it looks like nothing. */
export const textOf = (code: number) => (isPrivate(code) ? (code > 0xffff ? `\\U${hexOf(code).padStart(8, '0')}` : `\\u${hexOf(code)}`) : String.fromCodePoint(code))
export const hexOf = (code: number) => code.toString(16).toUpperCase().padStart(4, '0')
