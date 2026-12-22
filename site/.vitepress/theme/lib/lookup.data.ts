import { readFileSync } from 'node:fs'
import { defineLoader } from 'vitepress'

/** Things to find that aren't pages of text. Short keys, there are thousands. */
export interface Entry {
  /** Name */
  n: string
  /** Description */
  d: string
  /** Link */
  l: string
  k: 'module' | 'command' | 'switch' | 'hook' | 'type'
  /** Member names of a type */
  m?: string[]
}

declare const data: Entry[]
export { data }

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../../data/${name}.json`, import.meta.url), 'utf8'))
const brief = (text?: string | null) => (text ?? '').split('\n')[0].slice(0, 140)

export default defineLoader({
  watch: ['../../../../data/*.json'],
  load(): Entry[] {
    const hooks = new Map<string, Entry>()
    for (const hook of read('hooks')) {
      // Helpers of other hooks, like "OnBonusItemDropped [patch 1]".
      if (hook.name.includes('[')) continue
      if (!hooks.has(hook.name)) hooks.set(hook.name, { n: hook.name, d: brief(hook.summary), l: `/references/hooks/?hook=${hook.name}`, k: 'hook' })
    }

    return [
      ...read('modules').map((x: any): Entry => ({ n: `${x.name} module`, d: brief(x.summary), l: `/modules/${x.slug}`, k: 'module' })),
      ...read('commands').map((x: any): Entry => ({ n: x.name, d: brief(x.help), l: `/references/commands/?q=${encodeURIComponent(x.name)}`, k: 'command' })),
      ...read('switches').map((x: any): Entry => ({ n: x.name, d: brief(x.help), l: `/references/switches/#${x.name.replace(/^[+-]/, '')}`, k: 'switch' })),
      ...hooks.values(),
      ...read('api').map(
        (x: any): Entry => ({ n: x.name, d: brief(x.summary) || x.namespace, l: `/api/${x.slug}`, k: 'type', m: [...new Set<string>((x.members ?? []).filter((m: any) => m.kind !== 'constructor').map((m: any) => m.name))] })
      ),
    ]
  },
})
