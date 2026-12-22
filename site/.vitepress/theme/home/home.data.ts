import api from '../../../../data/api.json'
import commands from '../../../../data/commands.json'
import hooks from '../../../../data/hooks.json'
import modules from '../../../../data/modules.json'
import { moduleTitle } from '../lib/modules'

export interface HomeFacts {
  hooks: number
  types: number
  commands: number
  modules: { name: string; slug: string; summary: string | null; on: boolean }[]
}

declare const data: HomeFacts
export { data }

/** Entries like "OnBonusItemDropped [patch 1]" only help another hook. The hook reference leaves them out too. */
const names = new Set(hooks.map((x) => x.name).filter((x) => !x.includes('[')))

export default {
  load(): HomeFacts {
    return {
      hooks: names.size,
      types: api.length,
      commands: commands.length,
      modules: modules.map((module) => ({ name: moduleTitle(module.name), slug: module.slug, summary: module.summary, on: module.enabledByDefault || module.forceEnabled })),
    }
  },
}
