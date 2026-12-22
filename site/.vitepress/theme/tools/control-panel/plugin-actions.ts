import { reactive } from 'vue'
import { loadPlugin, pluginDetails, unloadPlugin, type Plugin, type PluginList } from '../server/calls'
import { quote, withoutExtension } from './format'
import type { Session } from './session'
import { change, messageOf, toast } from './toasts'

const COMPILE_TIMEOUT = 25_000
/** After this long with the same errors as before, it failed the same way again. */
const SAME_ERRORS = 8000
const CHECK_EVERY = 700

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time))

/** Loading, unloading and reloading, with what happened told at the end. */
export function usePluginActions(session: Session, canReload: () => boolean) {
  /** File names, without the extension, that something is happening to. */
  const busy = reactive(new Set<string>())

  const errorsOf = (list: PluginList, file: string) => list.failed.find((x) => x.file === file)?.errors ?? []

  async function whileBusy(file: string, run: () => Promise<unknown>) {
    if (busy.has(file)) return
    busy.add(file)
    try {
      await run()
    } catch (error) {
      toast('bad', messageOf(error))
    } finally {
      busy.delete(file)
    }
  }

  /** Compiling takes seconds and a failed one is never announced, so this looks until it is over. */
  async function follow(file: string, before: PluginList, isDone: (list: PluginList) => Promise<boolean>) {
    const start = Date.now()
    const known = JSON.stringify(errorsOf(before, file))
    while (Date.now() - start < COMPILE_TIMEOUT) {
      await wait(CHECK_EVERY)
      const list = await session.refreshPlugins()
      if (await isDone(list)) return 'loaded'
      const errors = errorsOf(list, file)
      if (errors.length && (JSON.stringify(errors) !== known || Date.now() - start > SAME_ERRORS)) return 'failed'
    }
    return errorsOf(await session.refreshPlugins(), file).length ? 'failed' : 'unknown'
  }

  function tell(result: string, name: string, done: string) {
    if (result === 'loaded') toast('good', done)
    else if (result === 'failed') toast('bad', `${name} didn’t compile. Its errors are at the top of the list.`)
    else toast('bad', `The server didn’t confirm ${name}. Look in the console.`)
  }

  const load = (file: string) =>
    whileBusy(file, async () => {
      const before = await session.refreshPlugins()
      loadPlugin(session.link, file)
      tell(await follow(file, before, async (list) => list.loaded.some((x) => withoutExtension(x.file) === file)), file, `${file} is loaded`)
    })

  const unload = (plugin: Plugin) =>
    whileBusy(withoutExtension(plugin.file), () =>
      change({
        write: () => unloadPlugin(session.link, plugin.name),
        check: async () => !(await session.refreshPlugins()).loaded.some((x) => x.file === plugin.file),
        done: `${plugin.name} is unloaded`,
        failed: `${plugin.name} is still loaded.`,
      })
    )

  const reload = (plugin: Plugin) => {
    const file = withoutExtension(plugin.file)
    return whileBusy(file, async () => {
      const before = await session.refreshPlugins()
      const start = Date.now()
      // The command looks for one name among both files and titles, so it only works where they are the same.
      if (canReload() && plugin.name.toLowerCase() === file.toLowerCase()) session.run(`c.reload ${file.includes(' ') ? quote(file) : file}`)
      else {
        unloadPlugin(session.link, plugin.name)
        await wait(500)
        loadPlugin(session.link, file)
      }
      const result = await follow(file, before, async (list) => {
        const now = list.loaded.find((x) => x.file === plugin.file)
        if (!now) return false
        // A fresh copy hasn't been up longer than this has been waiting.
        const { uptime } = await pluginDetails(session.link, now.name)
        return uptime <= (Date.now() - start) / 1000 + 1
      })
      tell(result, plugin.name, `${plugin.name} is reloaded`)
    })
  }

  return { busy, load, unload, reload }
}
