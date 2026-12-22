import { defineLoader } from 'vitepress'
import { describeHooks, readHooks, type HookCall } from './source'

declare const data: Record<string, HookCall[]>
export { data }

export default defineLoader({
  watch: ['../../../../../data/hooks.json'],
  load: () => describeHooks(readHooks()),
})
