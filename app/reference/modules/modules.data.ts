import { defineLoader } from 'vitepress'
import { summaries } from './read'
import type { ModuleSummary } from './types'

declare const data: ModuleSummary[]
export { data }

export default defineLoader({ load: (): ModuleSummary[] => summaries })
