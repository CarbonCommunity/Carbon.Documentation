/** A font of the game: a whole .ttf or .otf file, or a picture with every character in it. */
export interface FontData {
  /** What its maker calls it, like "Roboto Condensed Bold". */
  name: string
  file: Uint8Array | null
  atlas: FontAtlas | null
  /** The Unicode numbers of what it can write, in order. */
  characters: number[]
}

/** Where each character is in the picture that belongs to the same path. */
export interface FontAtlas {
  /** How large a line is in the picture. Everything about the glyphs is for this size. */
  size: number
  ascent: number
  lineHeight: number
  /** How many pixels around an edge get lighter the closer they are to it, 0 when the picture is just of the letters. */
  spread: number
  /** For each character, GLYPH_SIZE numbers. */
  glyphs: Float32Array
}

/** Left, bottom, right, top in the picture (0 to 1), then left, bottom, width, height and advance on the line. The last is 1 for those that lie on their side. */
export const GLYPH_SIZE = 10

const text = (...parts: unknown[]) => parts.filter(Boolean).join(' ')
/** Leaves out what only steers text, like tabs and line ends. */
const isShown = (code: number) => code > 32 && !(code >= 127 && code < 161)

/** The fields of a Font. Most have the file in them, and one only a picture of its letters. */
export function readFont(data: any): FontData {
  const file = Uint8Array.from(data.m_FontData ?? [])
  const name = text(data.m_FontNames?.[0] || data.m_Name)
  if (file.length) {
    return { name, file, atlas: null, characters: charactersOf(file) }
  }
  const rects = (data.m_CharacterRects ?? []).filter((x: any) => x.index >= 32)
  const glyphs = new Float32Array(rects.length * GLYPH_SIZE)
  rects.forEach(({ uv, vert, advance, flipped }: any, i: number) => {
    // Its height is counted down from the top, and the picture's along with it.
    glyphs.set([uv.x, uv.y, uv.x + uv.width, uv.y + uv.height, vert.x, vert.y + vert.height, vert.width, -vert.height, advance, flipped ? 1 : 0], i * GLYPH_SIZE)
  })
  const atlas = { size: data.m_FontSize, ascent: data.m_Ascent, lineHeight: data.m_LineSpacing, spread: 0, glyphs }
  return { name, file: null, atlas, characters: rects.map((x: any) => x.index) }
}

/** Whether these are the fields of a TextMesh Pro font with something in it. Some are filled while the game runs. */
export const isTextMeshFont = (data: any) => !!data.m_AtlasTextures && !!data.m_GlyphTable?.length && !!data.m_CharacterTable?.length

export function readTextMeshFont(data: any): FontData {
  const { m_FaceInfo: face, m_AtlasWidth: width, m_AtlasHeight: height } = data
  const byIndex = new Map<number, any>(data.m_GlyphTable.map((x: any) => [x.m_Index, x]))
  const found = data.m_CharacterTable.filter((x: any) => byIndex.has(x.m_GlyphIndex) && !byIndex.get(x.m_GlyphIndex).m_AtlasIndex)
  found.sort((a: any, b: any) => a.m_Unicode - b.m_Unicode)
  const glyphs = new Float32Array(found.length * GLYPH_SIZE)
  found.forEach((character: any, i: number) => {
    const { m_Metrics: m, m_GlyphRect: r } = byIndex.get(character.m_GlyphIndex)
    const place = [m.m_HorizontalBearingX, m.m_HorizontalBearingY - m.m_Height, m.m_Width, m.m_Height, m.m_HorizontalAdvance]
    glyphs.set([r.m_X / width, r.m_Y / height, (r.m_X + r.m_Width) / width, (r.m_Y + r.m_Height) / height, ...place], i * GLYPH_SIZE)
  })
  return {
    name: text(face.m_FamilyName, face.m_StyleName) || data.m_Name,
    file: null,
    atlas: { size: face.m_PointSize, ascent: face.m_AscentLine, lineHeight: face.m_LineHeight, spread: data.m_AtlasPadding, glyphs },
    characters: found.map((x: any) => x.m_Unicode),
  }
}

/** What a font file can write, from its "cmap" table. Mends the end of it, which one font gets wrong and browsers are strict about. */
export function charactersOf(file: Uint8Array): number[] {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const out = new Set<number>()
  let table = 0
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16
    if (view.getUint32(at) === 0x636d6170) table = view.getUint32(at + 8)
  }
  for (let i = 0; table && i < view.getUint16(table + 2); i++) {
    const platform = view.getUint16(table + 4 + i * 8)
    const at = table + view.getUint32(table + 8 + i * 8)
    const format = view.getUint16(at)
    // The ones for old Macs are about other numbers than Unicode's.
    if (platform === 1) continue
    if (format === 12) {
      for (let g = 0; g < view.getUint32(at + 12); g++) {
        const from = view.getUint32(at + 16 + g * 12)
        const to = view.getUint32(at + 20 + g * 12)
        for (let code = from; code <= to; code++) out.add(code)
      }
    } else if (format === 4) {
      const size = view.getUint16(at + 6)
      for (let s = 0; s < size; s += 2) {
        const to = view.getUint16(at + 14 + s)
        const from = view.getUint16(at + 16 + size + s)
        const delta = view.getUint16(at + 16 + size * 2 + s)
        const offsetAt = at + 16 + size * 3 + s
        const offset = view.getUint16(offsetAt)
        if (from === 0xffff && !offset) view.setUint16(at + 16 + size * 2 + s, 1)
        for (let code = from; code <= to && code < 0xffff; code++) {
          const glyph = offset ? view.getUint16(offsetAt + offset + (code - from) * 2) : (code + delta) & 0xffff
          if (glyph) out.add(code)
        }
      }
    }
  }
  return [...out].filter(isShown).sort((a, b) => a - b)
}
