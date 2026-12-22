import { defineLoader } from '../../../build/loader'
import { describeHooks, readHooks, type HookCall } from './source'

declare const data: Record<string, HookCall[]>
export { data }

export default defineLoader({
  load: () => describeHooks(readHooks()),
})
