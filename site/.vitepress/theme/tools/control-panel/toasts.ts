import { reactive } from 'vue'

export interface Toast {
  id: number
  kind: 'good' | 'bad' | 'info'
  text: string
  action?: { label: string; run: () => void }
}

export const toasts = reactive<Toast[]>([])
let nextId = 0

export function toast(kind: Toast['kind'], text: string, action?: Toast['action']) {
  const id = nextId++
  toasts.push({ id, kind, text, action })
  if (toasts.length > 4) toasts.shift()
  setTimeout(() => dismiss(id), kind === 'good' && !action ? 4000 : 9000)
}

export function dismiss(id: number) {
  const index = toasts.findIndex((x) => x.id === id)
  if (index >= 0) toasts.splice(index, 1)
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const CHECKS = [350, 700, 1200, 2000, 3000]

/**
 * Carbon never answers a change, so this asks for the state again until it shows.
 * `check` says whether it does.
 */
export async function change(options: { write: () => void; check: () => Promise<boolean>; done: string; failed: string }) {
  try {
    options.write()
    for (const delay of CHECKS) {
      await new Promise((resolve) => setTimeout(resolve, delay))
      if (await options.check()) {
        toast('good', options.done)
        return true
      }
    }
    toast('bad', options.failed)
  } catch (error) {
    toast('bad', `${options.failed} ${messageOf(error)}`)
  }
  return false
}
