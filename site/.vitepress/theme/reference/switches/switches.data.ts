import { readFileSync } from 'node:fs'
import { defineLoader } from 'vitepress'

export interface SwitchRow {
  name: string
  help: string
  inVanilla: boolean
}

declare const data: SwitchRow[]
export { data }

export default defineLoader({
  watch: ['../../../../../data/switches.json'],
  load(): SwitchRow[] {
    const switches: SwitchRow[] = JSON.parse(readFileSync(new URL('../../../../../data/switches.json', import.meta.url), 'utf8'))
    return switches.map(({ name, help, inVanilla }) => ({ name, help, inVanilla }))
  },
})
