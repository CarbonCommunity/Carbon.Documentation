import { listFiles, type FileEntry } from '../server/files'
import type { ServerConnection } from '../server/types'
import { withoutExtension } from './format'
import { storeOf } from './files/store'
import type { Panel } from './panel'
import { messageOf, toast } from './toasts'

/** Carbon can be set to look for plugins in folders too. Enough for those without going through a whole disk. */
const MAX_FOLDERS = 40

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The server only says the name of the file, not the folder it is in. */
async function findSource(server: ServerConnection, start: string, plugin: string) {
  const folders = [start]
  for (let i = 0; i < folders.length && i < MAX_FOLDERS; i++) {
    let entries: FileEntry[]
    try {
      entries = (await listFiles(server, folders[i])).entries
    } catch (error) {
      // One that can't be read doesn't matter while there are others.
      if (i === 0) throw error
      continue
    }
    const found = entries.find((x) => x.kind === 'text' && /\.cs$/i.test(x.name) && isSame(withoutExtension(x.name), plugin))
    if (found) return found.path
    folders.push(...entries.filter((x) => x.kind === 'folder').map((x) => x.path))
  }
  return null
}

/** Ways from a plugin to its files, for accounts that may read them. */
export function usePluginFiles({ entry, session, can, open }: Panel) {
  const store = () => storeOf(entry, session)
  const canOpen = () => can('files_view') && !!entry.saved.Bridge

  /** Line and column count from 1, as the compiler gives them. */
  async function openSource(plugin: string, at?: { line: number; column: number }) {
    try {
      const folder = await store().findPlace('plugins')
      const path = folder === undefined ? null : await findSource(session.link, folder, plugin)
      if (!path) return toast('bad', `There is no ${plugin}.cs in ${folder || 'the folder of the plugins'}. Packed plugins can’t be opened here.`)
      const file = store().open(path)
      if (at) file.target = { line: Math.max(0, at.line - 1), column: Math.max(0, at.column - 1) }
      open('files', path)
    } catch (error) {
      toast('bad', messageOf(error))
    }
  }

  /** The path of its config, if it has one under the usual name. */
  async function findConfig(plugin: string) {
    const folder = await store().findPlace('configs')
    if (folder === undefined) return null
    const { entries } = await listFiles(session.link, folder)
    return entries.find((x) => x.kind === 'text' && isSame(x.name, `${plugin}.json`))?.path ?? null
  }

  return { canOpen, openSource, findConfig }
}
