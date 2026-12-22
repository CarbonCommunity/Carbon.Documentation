import { defineLoader } from '../../../build/loader'
import { settingsFiles } from './read'
import type { SettingsFile } from './types'

/** Every config file the editor can open: "config", "webpanel" and one for each module that has settings. */
declare const data: Record<string, SettingsFile>
export { data }

export default defineLoader({ load: settingsFiles })
