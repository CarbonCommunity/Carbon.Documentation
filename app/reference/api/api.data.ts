import { defineLoader } from '../../../build/loader'
import { GROUPS, groupOf } from './groups'
import { api, fullName } from './read'
import type { TypeKind } from './types'
import { USAGE } from './usage'

/** [name, slug, kind, namespace, summary] of a type. Short, there are hundreds. */
export type TypeRow = [name: string, slug: string, kind: TypeKind, namespace: string, summary: string]

export interface ApiIndex {
  count: number
  start: { name: string; slug: string; text: string; isOxide: boolean }[]
  groups: { id: string; title: string; text: string; types: TypeRow[] }[]
}

declare const data: ApiIndex
export { data }

export default defineLoader({
  load(): ApiIndex {
    const rows = new Map<string, TypeRow[]>(GROUPS.map((group) => [group.id, []]))
    // Types inside another type are on that type's page.
    for (const type of api) {
      if (type.name.replace(/<.*>/, '').includes('.')) continue
      rows.get(groupOf(type))!.push([type.name, type.slug, type.kind, type.namespace, (type.summary ?? '').split('\n')[0]])
    }

    return {
      count: api.length,
      start: Object.entries(USAGE).flatMap(([name, usage]) => {
        const type = usage.isStart && api.find((x) => fullName(x) === name)
        return type ? [{ name: type.name, slug: type.slug, text: usage.text, isOxide: type.assembly === 'Carbon.Oxide' }] : []
      }),
      groups: GROUPS.map((group) => ({ ...group, types: rows.get(group.id)!.sort((a, b) => a[0].localeCompare(b[0])) })),
    }
  },
})
