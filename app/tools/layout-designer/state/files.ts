import { downloadText } from '../../lib/download'
import { parseCuiJson } from '../model/codegen'
import { ELEMENT_TYPES } from '../model/elements/registry'
import { defaultCanvas, type Example, type Layout, type LayoutData } from '../model/layout'
import { currentLayoutId } from './document'
import { addLayout, layouts, persist, replaceFolder, switchLayout } from './layouts'

// Layouts coming in and going out: files, the clipboard and the examples.

const EXAMPLES_FOLDER = 'Examples'

export const exportJson = (items: Layout[]) => {
  const out = items.map(({ name, folder, data }) => ({ name, ...(folder ? { folder } : {}), data }))
  return JSON.stringify(out.length === 1 ? out[0] : out, null, 2)
}

export const fileNameOf = (name: string) => name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'layout'

/** Saves what is open first, so the newest edit is in the file. */
export function downloadLayouts(items: Layout[]) {
  persist()
  downloadText(`${items.length === 1 ? fileNameOf(items[0].name) : 'layouts'}.json`, exportJson(items), 'application/json')
}

const TYPES = new Set<string>(ELEMENT_TYPES.map((x) => x.type))

function isLayoutData(value: unknown): value is LayoutData {
  const elements = (value as LayoutData | null)?.elements
  return (
    Array.isArray(elements) &&
    elements.every((x) => typeof x?.id === 'string' && TYPES.has(x.type) && x.props && [x.anchorMin, x.anchorMax, x.offsetMin, x.offsetMax].every((v) => typeof v?.x === 'number' && typeof v?.y === 'number'))
  )
}

/**
 * Adds the layouts in a file or a pasted text and opens the last one. Reads what this page exports, a copy of
 * its whole storage, and the JSON a plugin gets from `CuiElementContainer.ToJson()`.
 * Throws an error that can be shown.
 */
export function importJson(text: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('That isn’t JSON. Copy the whole text, from the first bracket to the last one.')
  }

  const cui = parseCuiJson(parsed)
  if (cui) {
    const { id } = addLayout('Imported UI', { elements: cui.elements, canvas: { ...defaultCanvas(), rootLayer: cui.rootLayer, rootName: cui.rootName } })
    switchLayout(id)
    return `Added ${cui.elements.length} elements from CUI JSON.`
  }

  const store = parsed as { layouts?: unknown } | null
  const items: unknown[] = Array.isArray(parsed) ? parsed : Array.isArray(store?.layouts) ? store.layouts : [parsed]
  const good = items.filter((x): x is Pick<Layout, 'name' | 'data' | 'folder'> => isLayoutData((x as Layout | null)?.data))
  if (!good.length) throw new Error('There is no layout in that. It takes files from this page and CUI JSON from a plugin.')

  const added = good.map((x) => addLayout(typeof x.name === 'string' ? x.name : 'Imported layout', x.data, typeof x.folder === 'string' ? x.folder : undefined))
  switchLayout(added.at(-1)!.id)
  const skipped = items.length - good.length
  return `Added ${added.length === 1 ? `“${added[0].name}”` : `${added.length} layouts`}.${skipped ? ` ${skipped} couldn’t be read.` : ''}`
}

// ---------- Examples ----------

let pending: Promise<Example[]> | null = null

export function loadExamples(): Promise<Example[]> {
  pending ??= fetch('/layout-designer/examples.json')
    .then((response) => {
      if (!response.ok) throw new Error(`The server answered with ${response.status}`)
      return response.json() as Promise<Example[]>
    })
    .catch((error) => {
      pending = null
      throw error
    })
  return pending
}

/** Opens one example as a layout of its own. Opening it again goes back to that one. */
export function openExample(example: Example) {
  const existing = layouts.value.find((x) => x.folder === EXAMPLES_FOLDER && x.name === example.name)
  switchLayout((existing ?? addLayout(example.name, example.data, EXAMPLES_FOLDER)).id)
}

/** Fresh copies of every example, in place of the ones that are there. */
export async function openAllExamples() {
  const examples = await loadExamples()
  const added = replaceFolder(EXAMPLES_FOLDER, examples.map(({ name, data }) => ({ name, data })))
  if (!currentLayoutId.value || !layouts.value.some((x) => x.id === currentLayoutId.value)) switchLayout(added[0].id)
  return added.length
}
