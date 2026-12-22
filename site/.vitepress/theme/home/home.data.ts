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

export default {
  load(): HomeFacts {
    return {
      hooks: hooks.length,
      types: api.length,
      commands: commands.length,
      modules: modules.map((module) => ({ name: moduleTitle(module.name), slug: module.slug, summary: module.summary, on: module.enabledByDefault || module.forceEnabled })),
    }
  },
}
