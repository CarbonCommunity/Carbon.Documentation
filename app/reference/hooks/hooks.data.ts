import { defineLoader } from '../../../build/loader'
import { briefHooks, readHooks, type HookBrief } from './source'

declare const data: HookBrief[]
export { data }

export default defineLoader({
  load: () => briefHooks(readHooks()),
})
