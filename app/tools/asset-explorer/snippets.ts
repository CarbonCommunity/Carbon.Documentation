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

export function prefabSnippets(path: string, facts: PrefabFacts): Snippet[] {
  if (facts.entity) return [{ name: 'Spawn it', code: `var entity = GameManager.server.CreateEntity(${quote(path)}, position);\nentity.Spawn();` }]
  if (facts.isEffect) return [{ name: 'Play it', code: `Effect.server.Run(${quote(path)}, position);` }]
  return []
}
