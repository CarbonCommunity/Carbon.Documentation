import { defineLoader } from 'vitepress'
import { briefHooks, readHooks, type HookBrief } from './source'

declare const data: HookBrief[]
export { data }

export default defineLoader({
  watch: ['../../../../../data/hooks.json'],
  load: () => briefHooks(readHooks()),
})
