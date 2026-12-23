import type { PrefabFacts } from '../rust-files/catalog'

export interface Snippet {
  name: string
  code: string
}

export interface Look {
  /** Red to alpha, 0 to 1. */
  color: [number, number, number, number]
  isSliced: boolean
}

const quote = (path: string) => `"${path}"`
/** Colors in CUI are four numbers in a text. */
export const colorText = (color: number[]) => color.map((x) => Number(x.toFixed(3))).join(' ')

export function spriteSnippets(path: string, { color, isSliced }: Look): Snippet[] {
  const text = quote(colorText(color))
  const component = [`Sprite = ${quote(path)}`, `Color = ${text}`, ...(isSliced ? ['ImageType = UnityEngine.UI.Image.Type.Sliced'] : [])]
  return [
    { name: 'LUI', code: `cui.v2.CreateSprite(parent, LuiPosition.MiddleCenter,\n\tnew LuiOffset(-32, -32, 32, 32), ${quote(path)}, ${text});` },
    {
      name: 'CUI',
      code: `cui.CreateSprite(container, parent, ${quote(path)}, ${text},\n\txMin: 0.5f, xMax: 0.5f, yMin: 0.5f, yMax: 0.5f,\n\tOxMin: -32, OxMax: 32, OyMin: -32, OyMax: 32);`,
    },
    { name: 'Component', code: `new CuiImageComponent\n{\n${component.map((x) => `\t${x}`).join(',\n')}\n}` },
    { name: 'JSON', code: JSON.stringify({ type: 'UnityEngine.UI.Image', sprite: path, color: colorText(color), ...(isSliced ? { imagetype: 'Sliced' } : {}) }, null, 2) },
  ]
}

export const textureSnippets = (path: string): Snippet[] => [{ name: 'Component', code: `new CuiRawImageComponent\n{\n\tSprite = ${quote(path)}\n}` }]

export const materialSnippets = (path: string): Snippet[] => [{ name: 'Component', code: `new CuiImageComponent\n{\n\tMaterial = ${quote(path)},\n\tColor = "1 1 1 1"\n}` }]

/** The fonts an interface can write with, by their files in assets/content/ui/fonts, and what Carbon calls them. */
const FONTS: Record<string, string> = {
  'robotocondensed-bold.ttf': 'RobotoCondensedBold',
  'robotocondensed-regular.ttf': 'RobotoCondensedRegular',
  'permanentmarker.ttf': 'PermanentMarker',
  'droidsansmono.ttf': 'DroidSansMono',
  'poxel.otf': 'Poxel',
  'lcd/lcd.ttf': 'LCD',
  'pressstart2p-regular.ttf': 'PressStart',
  'robotomono-bold.ttf': 'RobotoMonoBold',
  'robotomono-regular.ttf': 'RobotoMonoRegular',
  'dripping/adrip1.ttf': 'Dripping',
  'superchiby/super chiby.ttf': 'SuperChiby',
  '_roboto/roboto-regular.ttf': 'RobotoRegular',
  '_notosans/notosanscjksc-bold.otf': 'NotoSansCJKBold',
  '_nonenglish/arabic/notosansarabic-bold.ttf': 'NotoSansArabicBold',
  '_nonenglish/arabic/notosansarabic-regular.ttf': 'NotoSansArabicRegular',
  '_nonenglish/hebrew/notosanshebrew-bold.ttf': 'NotoSansHebrewBold',
  '_nonenglish/notoemoji-regular.ttf': 'NoToEmoji',
  '_nonenglish/currencysymbols/unifont-17.0.03.otf': 'Unifont',
}
const stem = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/( sdf)?\.\w+$/, '')

/** What an interface calls a font, also from the copy of it that is a picture. Empty when it can't use it. */
export function fontNameOf(path: string) {
  const name = path.replace('assets/content/ui/fonts/', '')
  return FONTS[name] ? name : path.endsWith('.asset') ? (Object.keys(FONTS).find((x) => stem(x) === stem(path)) ?? '') : ''
}

export function fontSnippets(path: string): Snippet[] {
  const name = fontNameOf(path)
  if (!name) return []
  const type = `CUI.Handler.FontTypes.${FONTS[name]}`
  return [
    { name: 'LUI', code: `cui.v2.CreateText(parent, LuiPosition.MiddleCenter, new LuiOffset(-100, -20, 100, 20),\n\t18, "1 1 1 1", "Hello", TextAnchor.MiddleCenter)\n\t.SetTextFont(${type});` },
    {
      name: 'CUI',
      code: `cui.CreateText(container, parent, "1 1 1 1", "Hello", 18,\n\txMin: 0.5f, xMax: 0.5f, yMin: 0.5f, yMax: 0.5f,\n\tOxMin: -100, OxMax: 100, OyMin: -20, OyMax: 20,\n\tfont: ${type});`,
    },
    { name: 'Component', code: `new CuiTextComponent\n{\n\tText = "Hello",\n\tFont = ${quote(name)},\n\tFontSize = 18\n}` },
    { name: 'JSON', code: JSON.stringify({ type: 'UnityEngine.UI.Text', text: 'Hello', font: name, fontSize: 18 }, null, 2) },
  ]
}

export function prefabSnippets(path: string, facts: PrefabFacts): Snippet[] {
  if (facts.entity) return [{ name: 'Spawn it', code: `var entity = GameManager.server.CreateEntity(${quote(path)}, position);\nentity.Spawn();` }]
  if (facts.isEffect) return [{ name: 'Play it', code: `Effect.server.Run(${quote(path)}, position);` }]
  return []
}
